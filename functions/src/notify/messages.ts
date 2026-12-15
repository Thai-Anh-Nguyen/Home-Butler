/**
 * Every sentence the bot posts or pushes, in one place (English first; M7 adds
 * Vietnamese here). Plain functions of data, no I/O. Messages name people in
 * plain text: Zalo bots can't @mention, so the app push is the real ping.
 */
import type { HouseContext } from "./index";
import { BillDoc, ChoreDoc, ChoreEventDoc, ChoreTaskDoc, ShareDoc } from "../model";
import { formatVnd } from "../bills/format";

const BOT = "@Bot butler";
const TZ = "Asia/Ho_Chi_Minh";

const date = (t: unknown): Date | null =>
  t && typeof (t as { toDate?: () => Date }).toDate === "function" ? (t as { toDate: () => Date }).toDate() : null;

/** "Sat 5 Dec, 16:00" in house time. */
export function when(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(d);
}

/** "16:00" in house time. */
export function clock(d: Date): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
}

/** Short app link, or nothing when APP_URL isn't set (local runs). */
export function link(path: string): string {
  const base = process.env.APP_URL?.trim().replace(/\/$/, "");
  return base ? `${base}${path}` : "";
}

const list = (names: string[]) => names.join(", ");
const withLink = (text: string, path: string) => (link(path) ? `${text}\n${link(path)}` : text);

// ---------------------------------------------------------------- bills

export function billPost(ctx: HouseContext, bill: BillDoc, shares: ShareDoc[]): string {
  const lines = [`🧾 ${bill.title} (bill ${bill.no})`];
  for (const s of shares) {
    lines.push(`${ctx.name(s.memberId)}: ${formatVnd(s.amount)}${s.status === "paid" ? " ✅" : ""}`);
  }
  lines.push(`Total: ${formatVnd(bill.total)}`);
  const deadline = date(bill.deadline);
  if (deadline) lines.push(`⏰ Pay by ${when(deadline)}`);
  lines.push(`Transfer to ${ctx.name(bill.payeeId)} with the QR, then say "${BOT} paid".`);
  return withLink(lines.join("\n"), `/b/${bill.no}`);
}

export function billReminder(ctx: HouseContext, bill: BillDoc, unpaid: ShareDoc[]): string {
  const deadline = date(bill.deadline);
  const who = unpaid.map((s) => `${ctx.name(s.memberId)} (${formatVnd(s.amount)})`);
  return withLink(`⏰ Bill ${bill.no} is due today at ${deadline ? clock(deadline) : "the deadline"}. Still to pay: ${list(who)}.`, `/b/${bill.no}`);
}

export function billLate(ctx: HouseContext, bill: BillDoc, memberIds: string[]): string {
  const who = list(memberIds.map(ctx.name));
  return `⚠️ ${who} missed the bill ${bill.no} deadline. cc ${ctx.name(bill.payeeId)}`;
}

export function billSettled(bill: BillDoc): string {
  return `✅ Bill ${bill.no} (${bill.title}) is fully paid. Thanks everyone!`;
}

export function billUpdated(
  ctx: HouseContext,
  bill: BillDoc,
  shares: ShareDoc[],
  resets: { memberId: string; oldAmount: number | null; newAmount: number | null }[],
): string {
  const lines = [`✏️ Bill ${bill.no} was updated. Amounts now:`];
  for (const s of shares) lines.push(`${ctx.name(s.memberId)}: ${formatVnd(s.amount)}${s.status === "paid" ? " ✅" : ""}`);
  for (const r of resets) {
    lines.push(r.newAmount === null
      ? `${ctx.name(r.memberId)} is no longer on this bill (was ${formatVnd(r.oldAmount ?? 0)}).`
      : `${ctx.name(r.memberId)}: changed from ${formatVnd(r.oldAmount ?? 0)} to ${formatVnd(r.newAmount)}. Please pay the new amount.`);
  }
  return withLink(lines.join("\n"), `/b/${bill.no}`);
}

export function billDeleted(ctx: HouseContext, no: number, title: string, resets: { memberId: string; oldAmount: number | null }[]): string {
  const refunds = resets.map((r) => `${ctx.name(r.memberId)} (${formatVnd(r.oldAmount ?? 0)})`);
  return `🗑️ Bill ${no} (${title}) was deleted.` + (refunds.length ? ` Already paid: ${list(refunds)}.` : "");
}

export const pushBillPosted = (bill: BillDoc) => `New bill: ${bill.title}. Tap to see your share.`;
export const pushBillReminder = (bill: BillDoc) => `Bill ${bill.no} is due today.`;
export const pushPaidClaimed = (ctx: HouseContext, bill: BillDoc, uid: string, amount: number) =>
  `${ctx.name(uid)} says they paid ${formatVnd(amount)} for bill ${bill.no}. Tap to confirm.`;
export const pushShareReset = (bill: BillDoc, oldAmount: number | null, newAmount: number | null) =>
  newAmount === null
    ? `You're no longer on bill ${bill.no}.`
    : `Your share of bill ${bill.no} changed from ${formatVnd(oldAmount ?? 0)} to ${formatVnd(newAmount)}. Please pay the new amount.`;

// ---------------------------------------------------------------- chores

export function choreAssigned(ctx: HouseContext, chore: ChoreDoc, task: ChoreTaskDoc): string {
  const due = date(task.due);
  const by = due ? ` by ${clock(due)}` : "";
  if (chore.kind === "everyone") {
    return `📋 Today: ${chore.name}, everyone${by}. When it's finished, one of you says "${BOT} ${chore.keyword} done".`;
  }
  return `📋 Today: ${chore.name}, ${list(task.assigneeIds.map(ctx.name))}${by}. Say "${BOT} ${chore.keyword} done" when it's done.`;
}

export function choreOverdue(ctx: HouseContext, chore: ChoreDoc, task: ChoreTaskDoc): string {
  return `⏰ ${chore.name} wasn't done on time. ${list(task.assigneeIds.map(ctx.name))}, it's still open.`;
}

export function choreUnmarked(chore: ChoreDoc): string {
  return `📋 Nobody marked ${chore.name} as done. If you did it, say "${BOT} ${chore.keyword} done".`;
}

export function choreNudge(ctx: HouseContext, chore: ChoreDoc, targetIds: string[], reason: "full" | "remindAfterDays", lastDone: Date | null): string {
  const who = list(targetIds.map(ctx.name));
  if (reason === "remindAfterDays") {
    const days = lastDone ? Math.floor((Date.now() - lastDone.getTime()) / 86_400_000) : null;
    return `🔔 Nobody has done ${chore.name}${days !== null ? ` in ${days} days` : " yet"}. ${who}, your turn?`;
  }
  return `🔔 ${chore.name}: ${who}, it's your turn.`;
}

export function flagRaised(ctx: HouseContext, chore: ChoreDoc, e: ChoreEventDoc): string {
  return `🚩 ${ctx.name(e.flag?.by ?? "")} flagged ${ctx.name(e.memberId)}'s ${chore.name}. ${ctx.name(ctx.house.managerId)} will check.`;
}

export function flagResolved(ctx: HouseContext, chore: ChoreDoc, e: ChoreEventDoc, decision: "dismiss" | "uphold"): string {
  return decision === "uphold"
    ? `🚩 Flag upheld: ${ctx.name(e.memberId)}'s ${chore.name} doesn't count, and it's their turn again.`
    : `🚩 Flag dismissed: ${ctx.name(e.memberId)}'s ${chore.name} stands.`;
}

// ---------------------------------------------------------------- bot replies

export const HELP = [
  `Start every command with ${BOT}:`,
  "• <chore> done: you did it (e.g. trash done)",
  "• <chore> full: tell whoever's turn it is",
  "• turns: whose turn it is",
  "• flag <chore>: the last done wasn't really done",
  "• paid: you transferred your share (add a receipt in the app)",
  "• bill: who still owes",
  "Payee only: ok <name>, ok all · Manager only: undo <chore>",
].join("\n");

export const UNKNOWN = `Try: trash done, paid, turns, help`;

export const unknownSender = (managerName: string) => `I don't know you yet; ${managerName} will link you.`;

export function doneReply(ctx: HouseContext, chore: ChoreDoc, r: { kind: string; next: string | null; doneIds: string[]; absentIds: string[] }): string {
  if (r.kind === "everyone") {
    const absent = r.absentIds.length ? ` (missed: ${list(r.absentIds.map(ctx.name))})` : "";
    return `✅ ${chore.name}: done by everyone${absent}.`;
  }
  const next = r.next ? ` Next: ${ctx.name(r.next)}.` : "";
  return `✅ ${chore.name}: ${ctx.name(r.doneIds[0])} done.${next}`;
}

export function turnsReply(ctx: HouseContext, chores: { chore: ChoreDoc; openTask: ChoreTaskDoc | null }[]): string {
  if (chores.length === 0) return "No chores are set up yet.";
  const lines = chores.map(({ chore, openTask }) => {
    if (chore.kind === "everyone") {
      return `• ${chore.name}: everyone${openTask ? ", open now" : chore.schedule?.type === "monthly" ? `, on day ${chore.schedule.day}` : ""}`;
    }
    if (openTask) {
      const due = date(openTask.due);
      return `• ${chore.name}: ${list(openTask.assigneeIds.map(ctx.name))} (${openTask.status === "overdue" ? "overdue" : `due ${due ? clock(due) : "today"}`})`;
    }
    return `• ${chore.name}: ${chore.queue[0] ? ctx.name(chore.queue[0]) : "nobody"}${chore.kind === "rotation" ? " next" : ""}`;
  });
  return ["Turns:", ...lines].join("\n");
}

export function undoReply(ctx: HouseContext, chore: ChoreDoc, memberId: string): string {
  return `↩️ Undid ${ctx.name(memberId)}'s ${chore.name}. It's their turn again.`;
}

export function paidReply(ctx: HouseContext, uid: string, r: { no: number; amount: number }, payeeId: string): string {
  // Zalo can't send a photo with an @mention, so receipts go through the app link.
  return withLink(`💸 ${ctx.name(uid)} paid ${formatVnd(r.amount)} for bill ${r.no}. Waiting for ${ctx.name(payeeId)} to confirm.`, `/b/${r.no}`);
}

export function okReply(ctx: HouseContext, r: { no: number; acceptedIds: string[] }): string {
  return `✅ Confirmed for bill ${r.no}: ${list(r.acceptedIds.map(ctx.name))}.`;
}

export function billStatusReply(
  ctx: HouseContext,
  s: { no: number; title: string; deadline: string | null; unpaid: { memberId: string; amount: number; late: boolean }[]; pending: { memberId: string }[] },
): string {
  const lines = [`🧾 Bill ${s.no}: ${s.title}${s.deadline ? ` · due ${when(new Date(s.deadline))}` : ""}`];
  lines.push(s.unpaid.length
    ? `Still to pay: ${list(s.unpaid.map((u) => `${ctx.name(u.memberId)} ${formatVnd(u.amount)}${u.late ? " (late)" : ""}`))}`
    : "Nobody left to pay.");
  if (s.pending.length) lines.push(`Waiting for confirmation: ${list(s.pending.map((p) => ctx.name(p.memberId)))}`);
  return withLink(lines.join("\n"), `/b/${s.no}`);
}

export function whichBill(cmd: string, nos: number[]): string {
  return `Which bill? ${nos.map((n) => `"${BOT} ${cmd} ${n}"`).join(" or ")}`;
}

export function whoReply(name: string, options: string[]): string {
  return `Who is "${name}"? Try: ${options.map((o) => `ok ${o}`).join(" / ")}`;
}

export const unknownChore = (keyword: string, keywords: string[]) =>
  `There's no chore "${keyword}".${keywords.length ? ` Chores: ${keywords.join(", ")}.` : ""}`;
