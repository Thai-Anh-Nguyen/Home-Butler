/**
 * Callables for the web app and the schedules (architecture §5).
 * Each callable is a thin wrapper: the operation does the checking.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { Actor, assertManager, callable } from "./ops";
import * as members from "./house/members";
import { SEND_SECRETS } from "./secrets";
import * as choreOps from "./chores/ops";
import * as billOps from "./bills/ops";
import { cleanupBotMessages, cleanupHouse, dailyForHouse, deadlinesForHouse, forEachHouse } from "./jobs";

const TZ = "Asia/Ho_Chi_Minh";

// House and Zalo identity (Manager)
export const updateMember = callable(members.updateMember);
export const linkZalo = callable(members.linkZalo);
export const unlinkZalo = callable(members.unlinkZalo);
export const linkZaloGroup = callable(members.linkZaloGroup);

// Chores
export const saveChore = callable(choreOps.saveChore);
export const deleteChore = callable(choreOps.deleteChore);
export const markDone = callable((a: Actor, i: choreOps.MarkDoneInput) => choreOps.markDone(a, i));
export const nudge = callable(choreOps.nudge);
export const flagDone = callable((a: Actor, i: { eventId?: string; choreId?: string }) => choreOps.flag(a, i));
export const resolveFlag = callable((a: Actor, i: { eventId: string; decision: "dismiss" | "uphold" }) => choreOps.resolveFlag(a, i));
export const undoLast = callable((a: Actor, i: { choreId: string }) => choreOps.undoLast(a, i));

// Bills
export const saveBill = callable((a: Actor, i: billOps.SaveBillInput) => billOps.saveBill(a, i));
export const deleteBill = callable(billOps.deleteBill);
export const markPaid = callable((a: Actor, i: billOps.MarkPaidInput) => billOps.markPaid(a, i));
export const acceptPayment = callable((a: Actor, i: billOps.AcceptPaymentInput) => billOps.acceptPayment(a, i));

/** Manager: run the daily and deadline jobs for their house now (the emulator never fires schedules). */
export const runNow = callable(async (actor: Actor) => {
  await assertManager(actor);
  const daily = await dailyForHouse(actor.houseId);
  const deadlines = await deadlinesForHouse(actor.houseId);
  return { events: [...daily, ...deadlines] };
});

// The Zalo bot
export { zaloWebhook } from "./bot";

// Schedules (house time)
export const runDaily = onSchedule({ schedule: "0 8 * * *", timeZone: TZ, secrets: SEND_SECRETS }, () => forEachHouse((h) => dailyForHouse(h)));
export const checkDeadlines = onSchedule({ schedule: "0 * * * *", timeZone: TZ, secrets: SEND_SECRETS }, () => forEachHouse((h) => deadlinesForHouse(h)));
export const cleanup = onSchedule({ schedule: "0 3 * * *", timeZone: TZ }, async () => {
  await forEachHouse((h) => cleanupHouse(h));
  await cleanupBotMessages();
});
