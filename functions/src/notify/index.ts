/**
 * The only module that sends to FCM or Zalo (architecture §3.6, §7).
 *
 * Operations report *what happened* as a typed event; this module decides who
 * hears it and how it's worded (group post via the bot, push to members).
 * Keeping the wording here means English → Vietnamese (M7) touches one place.
 *
 * M2b: logs only. M3 adds the Zalo group posts; M5 adds FCM push.
 */
import { logger } from "firebase-functions/v2";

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

export async function notify(houseId: string, event: HouseEvent): Promise<void> {
  logger.info("notify", { houseId, ...event });
}
