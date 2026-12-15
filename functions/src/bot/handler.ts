/**
 * Zalo bot: one incoming message → one operation → one reply (architecture §3.5, §6).
 *
 * The only code that *receives* from Zalo. It identifies the sender by their
 * Zalo user id (linked by the Manager), parses the command, calls the same
 * operation the app calls, and replies in one line. Used by the webhook
 * (deployed) and by `bot:poll` (local), so both behave identically.
 */
import { logger } from "firebase-functions/v2";
import { Actor, OpError, db, houseRef, ts } from "../ops";
import { ChoreDoc, ChoreTaskDoc, MemberDoc } from "../model";
import { matchMembers } from "../names";
import { parseCommand } from "./parse";
import { HouseContext, houseContext, postToGroup } from "../notify";
import * as msg from "../notify/messages";
import * as choreOps from "../chores/ops";
import * as billOps from "../bills/ops";
import { rememberUnknownSender } from "../house/members";

export interface ZaloMessage {
  message_id: string;
  date?: number;
  message_type?: string;
  from: { id: string; display_name?: string; is_bot?: boolean };
  chat: { id: string; chat_type?: string };
  text?: string;
}

export interface ZaloUpdate {
  event_name: string;
  message?: ZaloMessage;
}

export type Outcome =
  | { status: "ignored"; why: string }
  | { status: "replied"; houseId: string; reply: string | null };

const botName = () => process.env.ZALO_BOT_NAME?.trim() || "Bot butler";

export async function handleUpdate(update: ZaloUpdate, now = new Date()): Promise<Outcome> {
  const m = update.message;
  if (!m || !m.from || !m.chat) return { status: "ignored", why: "no message" };
  if (m.from.is_bot) return { status: "ignored", why: "from a bot" };
  if (update.event_name !== "message.text.received") {
    return { status: "ignored", why: `event ${update.event_name}` };
  }

  // Zalo may deliver a message twice (webhook retries): act once.
  try {
    await db().doc(`botMessages/${m.message_id}`).create({ at: ts(now) });
  } catch {
    return { status: "ignored", why: "duplicate" };
  }

  const group = await db().doc(`zaloGroups/${m.chat.id}`).get();
  if (!group.exists) return { status: "ignored", why: "chat not linked to a house" };
  const houseId = group.get("houseId") as string;
  const ctx = await houseContext(houseId);

  const reply = await respond(ctx, m, now);
  if (reply) await postToGroup(ctx, reply);
  return { status: "replied", houseId, reply };
}

async function respond(ctx: HouseContext, m: ZaloMessage, now: Date): Promise<string | null> {
  const houseId = ctx.houseId;
  const members = (await houseRef(houseId).collection("members").get()).docs.map((d) => ({ uid: d.id, ...(d.data() as MemberDoc) }));
  const sender = members.find((x) => x.zaloUserId === m.from.id);
  if (!sender) {
    await rememberUnknownSender(houseId, m.from.id, m.from.display_name ?? "Unknown");
    return msg.unknownSender(ctx.name(ctx.house.managerId));
  }

  const actor: Actor = { uid: sender.uid, houseId };
  const cmd = parseCommand(m.text ?? "", botName());
  try {
    switch (cmd.type) {
      case "help":
        return msg.HELP;
      case "unknown":
        return msg.UNKNOWN;

      case "turns": {
        const chores = (await houseRef(houseId).collection("chores").where("active", "==", true).get()).docs;
        const rows = await Promise.all(chores.map(async (c) => {
          const open = await houseRef(houseId).collection("choreTasks")
            .where("choreId", "==", c.id).where("status", "in", ["todo", "overdue"]).orderBy("date", "desc").limit(1).get();
          return { chore: c.data() as ChoreDoc, openTask: open.empty ? null : (open.docs[0].data() as ChoreTaskDoc) };
        }));
        return msg.turnsReply(ctx, rows);
      }

      case "done":
      case "full":
      case "flag":
      case "undo": {
        const chore = await choreByKeyword(houseId, cmd.keyword);
        if (cmd.type === "done") {
          const r = await choreOps.markDone(actor, { choreId: chore.id }, now);
          return msg.doneReply(ctx, chore.doc, r);
        }
        if (cmd.type === "full") {
          await choreOps.nudge(actor, { choreId: chore.id }); // its notice is the group post
          return null;
        }
        if (cmd.type === "flag") {
          await choreOps.flag(actor, { choreId: chore.id }, now); // its notice is the group post
          return null;
        }
        const undone = await choreOps.undoLast(actor, { choreId: chore.id }, now);
        return msg.undoReply(ctx, chore.doc, undone.memberId);
      }

      case "paid": {
        const r = await billOps.markPaid(actor, { billNo: cmd.billNo }, now);
        const payeeId = (await houseRef(houseId).collection("bills").doc(r.billId).get()).get("payeeId") as string;
        return msg.paidReply(ctx, actor.uid, r, payeeId);
      }

      case "ok": {
        let memberId: string | "all" = "all";
        if (cmd.target !== "all") {
          const found = matchMembers(cmd.target.name, members);
          if (found.length !== 1) return msg.whoReply(cmd.target.name, members.filter((x) => x.uid !== actor.uid).map((x) => x.nickname));
          memberId = found[0].uid;
        }
        const r = await billOps.acceptPayment(actor, { billNo: cmd.billNo, memberId }, now);
        return msg.okReply(ctx, r); // a settled bill also gets its own post
      }

      case "bill":
        return msg.billStatusReply(ctx, await billOps.billStatus(actor, { billNo: cmd.billNo }));
    }
  } catch (e) {
    if (e instanceof OpError) {
      const ambiguous = (e.details as { ambiguous?: number[] } | undefined)?.ambiguous;
      if (ambiguous && (cmd.type === "paid" || cmd.type === "ok" || cmd.type === "bill")) {
        return msg.whichBill(cmd.type === "ok" ? `ok ${cmd.target === "all" ? "all" : cmd.target.name}` : cmd.type, ambiguous);
      }
      return e.message;
    }
    logger.error("bot command failed", { houseId, text: m.text, message: (e as Error).message });
    return "Something went wrong. Try again, or use the app.";
  }
}

async function choreByKeyword(houseId: string, keyword: string): Promise<{ id: string; doc: ChoreDoc }> {
  const chores = await houseRef(houseId).collection("chores").where("active", "==", true).get();
  const found = chores.docs.find((d) => d.get("keyword") === keyword);
  if (!found) throw new OpError("not-found", msg.unknownChore(keyword, chores.docs.map((d) => d.get("keyword") as string)));
  return { id: found.id, doc: found.data() as ChoreDoc };
}
