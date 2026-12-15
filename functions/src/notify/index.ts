/**
 * The only module that sends to FCM or Zalo (architecture §3.6, §7).
 *
 * Operations report *what happened* as a typed event; this module decides who
 * hears it and how it's worded: a group post through the Zalo bot, and (M5)
 * a push to the members concerned. All wording lives in ./messages, so
 * Vietnamese (M7) touches one place.
 */
import { getStorage } from "firebase-admin/storage";
import { logger } from "firebase-functions/v2";
import { houseRef, toDate } from "../ops";
import { BillDoc, ChoreDoc, ChoreEventDoc, ChoreTaskDoc, HouseDoc, MemberDoc, ShareDoc } from "../model";
import * as msg from "./messages";
import { sendPhoto, sendText } from "./zalo";

export type HouseEvent =
  // Bills
  | { type: "billPosted"; billId: string }
  | { type: "paidClaimed"; billId: string; memberId: string }
  | { type: "billReminder"; billId: string; memberIds: string[] }
  | { type: "billLate"; billId: string; memberIds: string[] }
  | { type: "billSettled"; billId: string }
  | { type: "billUpdated"; billId: string; resets: { memberId: string; oldAmount: number | null; newAmount: number | null }[] }
  | { type: "billDeleted"; no: number; title: string; resets: { memberId: string; oldAmount: number | null }[] }
  // Chores
  | { type: "choreAssigned"; taskId: string }
  | { type: "choreOverdue"; taskId: string }
  | { type: "choreUnmarked"; taskId: string }
  | { type: "choreNudge"; choreId: string; targetIds: string[]; reason: "full" | "remindAfterDays" }
  | { type: "flagRaised"; eventId: string }
  | { type: "flagResolved"; eventId: string; decision: "dismiss" | "uphold" };

/** What a message needs to know about the house. */
export interface HouseContext {
  houseId: string;
  house: HouseDoc;
  /** uid → nickname */
  names: Map<string, string>;
  name: (uid: string) => string;
}

export async function houseContext(houseId: string): Promise<HouseContext> {
  const ref = houseRef(houseId);
  const [h, m] = await Promise.all([ref.get(), ref.collection("members").orderBy("joinedAt").get()]);
  const names = new Map(m.docs.map((d) => [d.id, (d.data() as MemberDoc).nickname]));
  return { houseId, house: h.data() as HouseDoc, names, name: (uid) => names.get(uid) ?? "someone" };
}

/** Post text to the house's Zalo group (no-op without a linked group or token). */
export async function postToGroup(ctx: HouseContext, text: string): Promise<void> {
  if (!ctx.house.zaloGroupId) {
    logger.info("no zalo group linked", { houseId: ctx.houseId, text });
    return;
  }
  await sendText(ctx.house.zaloGroupId, text);
}

async function storageImage(path: string): Promise<{ bytes: Uint8Array; type: string } | null> {
  try {
    const file = getStorage().bucket().file(path);
    const [[bytes], [meta]] = await Promise.all([file.download(), file.getMetadata()]);
    return { bytes, type: (meta.contentType as string) || "image/jpeg" };
  } catch (e) {
    logger.warn("could not read image", { path, message: (e as Error).message });
    return null;
  }
}

/** M5: FCM web push. Until then, log who would be pinged. */
async function push(ctx: HouseContext, uids: string[], text: string): Promise<void> {
  if (uids.length) logger.info("push (M5)", { houseId: ctx.houseId, to: uids.map(ctx.name), text });
}

export async function notify(houseId: string, event: HouseEvent): Promise<void> {
  try {
    await deliver(await houseContext(houseId), event);
  } catch (e) {
    // A failed notice must never undo or fail the operation that caused it.
    logger.error("notify failed", { houseId, event, message: (e as Error).message });
  }
}

async function deliver(ctx: HouseContext, event: HouseEvent): Promise<void> {
  const ref = houseRef(ctx.houseId);
  const bill = async (id: string) => {
    const b = await ref.collection("bills").doc(id).get();
    const s = await ref.collection("shares").where("billId", "==", id).get();
    return { bill: b.data() as BillDoc, shares: s.docs.map((d) => d.data() as ShareDoc) };
  };
  const task = async (id: string) => {
    const t = (await ref.collection("choreTasks").doc(id).get()).data() as ChoreTaskDoc;
    const c = (await ref.collection("chores").doc(t.choreId).get()).data() as ChoreDoc;
    return { task: t, chore: c };
  };
  const everyone = [...ctx.names.keys()];

  switch (event.type) {
    case "billPosted": {
      const { bill: b, shares } = await bill(event.billId);
      const groupId = ctx.house.zaloGroupId;
      if (groupId) {
        for (const p of b.photoPaths) {
          const img = await storageImage(p);
          if (img) await sendPhoto(groupId, img.bytes, img.type);
        }
      }
      const text = msg.billPost(ctx, b, shares);
      const qr = ctx.house.qrImagePath ? await storageImage(ctx.house.qrImagePath) : null;
      if (groupId && qr) await sendPhoto(groupId, qr.bytes, qr.type, text);
      else await postToGroup(ctx, text);
      await push(ctx, everyone.filter((u) => u !== b.payeeId), msg.pushBillPosted(b));
      return;
    }
    case "paidClaimed": {
      const { bill: b, shares } = await bill(event.billId);
      const s = shares.find((x) => x.memberId === event.memberId);
      await push(ctx, [b.payeeId], msg.pushPaidClaimed(ctx, b, event.memberId, s?.amount ?? 0));
      return;
    }
    case "billReminder": {
      const { bill: b, shares } = await bill(event.billId);
      await postToGroup(ctx, msg.billReminder(ctx, b, shares.filter((s) => event.memberIds.includes(s.memberId))));
      await push(ctx, event.memberIds, msg.pushBillReminder(b));
      return;
    }
    case "billLate": {
      const { bill: b } = await bill(event.billId);
      await postToGroup(ctx, msg.billLate(ctx, b, event.memberIds));
      await push(ctx, [...event.memberIds, ctx.house.managerId], msg.billLate(ctx, b, event.memberIds));
      return;
    }
    case "billSettled": {
      const { bill: b } = await bill(event.billId);
      await postToGroup(ctx, msg.billSettled(b));
      return;
    }
    case "billUpdated": {
      const { bill: b, shares } = await bill(event.billId);
      await postToGroup(ctx, msg.billUpdated(ctx, b, shares, event.resets));
      for (const r of event.resets) await push(ctx, [r.memberId], msg.pushShareReset(b, r.oldAmount, r.newAmount));
      return;
    }
    case "billDeleted":
      await postToGroup(ctx, msg.billDeleted(ctx, event.no, event.title, event.resets));
      return;

    case "choreAssigned": {
      const { task: t, chore } = await task(event.taskId);
      await postToGroup(ctx, msg.choreAssigned(ctx, chore, t));
      await push(ctx, t.assigneeIds, msg.choreAssigned(ctx, chore, t));
      return;
    }
    case "choreOverdue": {
      const { task: t, chore } = await task(event.taskId);
      await postToGroup(ctx, msg.choreOverdue(ctx, chore, t));
      await push(ctx, t.assigneeIds, msg.choreOverdue(ctx, chore, t));
      return;
    }
    case "choreUnmarked": {
      const { chore } = await task(event.taskId);
      await postToGroup(ctx, msg.choreUnmarked(chore));
      return;
    }
    case "choreNudge": {
      const chore = (await ref.collection("chores").doc(event.choreId).get()).data() as ChoreDoc;
      const last = toDate(chore.lastDoneAt);
      const text = msg.choreNudge(ctx, chore, event.targetIds, event.reason, last);
      await postToGroup(ctx, text);
      await push(ctx, event.targetIds, text);
      return;
    }
    case "flagRaised":
    case "flagResolved": {
      const e = (await ref.collection("choreEvents").doc(event.eventId).get()).data() as ChoreEventDoc;
      const chore = (await ref.collection("chores").doc(e.choreId).get()).data() as ChoreDoc;
      if (event.type === "flagRaised") {
        await postToGroup(ctx, msg.flagRaised(ctx, chore, e));
        await push(ctx, [ctx.house.managerId], msg.flagRaised(ctx, chore, e));
      } else {
        await postToGroup(ctx, msg.flagResolved(ctx, chore, e, event.decision));
        await push(ctx, [e.memberId], msg.flagResolved(ctx, chore, e, event.decision));
      }
      return;
    }
  }
}
