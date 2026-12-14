/**
 * Scheduled jobs (architecture §5). Each works on one house and is idempotent,
 * so the schedules, the Manager's "Run now" and re-runs can't double anything.
 *
 * - dailyForHouse (08:00): create today's scheduled tasks and announce them;
 *   on-call "remind after N days"; next-morning reminder for an unmarked
 *   everyone-chore.
 * - deadlinesForHouse (hourly): chores past due → overdue (+ missed mark for
 *   rotation); bills → deadline-day reminder, then late marks at the deadline.
 * - cleanupHouse (03:00): old photos, resolved suggestions, old scores.
 */
import { Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { logger } from "firebase-functions/v2";
import { db, houseRef, toDate, ts } from "../ops";
import { BillDoc, ChoreDoc, ChoreTaskDoc, ShareDoc } from "../model";
import { currentTurn } from "../queue";
import { daysBetween, deadlinePhase, dueAt, isDueOn, localDate, monthKey } from "../schedule";
import { bumpScore } from "../chores/ops";
import { HouseEvent, notify } from "../notify";

const DAY_MS = 24 * 3_600_000;
const PHOTO_DAYS = 7;
const SCORE_MONTHS = 12;

export async function dailyForHouse(houseId: string, now = new Date()): Promise<HouseEvent[]> {
  const house = houseRef(houseId);
  const today = localDate(now);
  const out: HouseEvent[] = [];
  const chores = await house.collection("chores").where("active", "==", true).get();

  for (const c of chores.docs) {
    const chore = c.data() as ChoreDoc;

    if (chore.kind === "onCall") {
      if (!chore.remindAfterDays || chore.queue.length === 0) continue;
      const last = toDate(chore.lastDoneAt);
      const reminded = toDate(chore.lastRemindedAt);
      const quietFor = last ? daysBetween(last, now) : Infinity;
      const remindedToday = reminded && localDate(reminded).iso === today.iso;
      if (quietFor >= chore.remindAfterDays && !remindedToday) {
        await c.ref.update({ lastRemindedAt: ts(now) });
        out.push({ type: "choreNudge", choreId: c.id, targetIds: chore.queue.slice(0, 1), reason: "remindAfterDays" });
      }
      continue;
    }

    if (!chore.schedule || !isDueOn(chore.schedule, today)) continue;
    const taskRef = house.collection("choreTasks").doc(`${c.id}_${today.iso}`);
    const created = await db().runTransaction(async (tx) => {
      const [existing, fresh] = await Promise.all([tx.get(taskRef), tx.get(c.ref)]);
      if (existing.exists) return false;
      const queue = (fresh.data() as ChoreDoc).queue;
      const assigneeIds = chore.kind === "rotation" ? [currentTurn(queue)].filter((x): x is string => !!x) : [...queue];
      if (assigneeIds.length === 0) return false;
      const task: ChoreTaskDoc = {
        choreId: c.id, date: today.iso, due: ts(dueAt(today.iso, chore.dueHour ?? 22)), assigneeIds,
        status: "todo", doneBy: null, doneAt: null, absentIds: [], remindedAt: null,
      };
      tx.set(taskRef, task);
      return true;
    });
    if (created) out.push({ type: "choreAssigned", taskId: taskRef.id });
  }

  // Everyone-chores nobody marked by their due time: remind the next morning, once.
  const unmarked = await house.collection("choreTasks").where("status", "==", "overdue").where("remindedAt", "==", null).get();
  for (const t of unmarked.docs) {
    const chore = chores.docs.find((c) => c.id === t.get("choreId"))?.data() as ChoreDoc | undefined;
    if (chore?.kind !== "everyone") continue;
    await t.ref.update({ remindedAt: ts(now) });
    out.push({ type: "choreUnmarked", taskId: t.id });
  }

  for (const e of out) await notify(houseId, e);
  return out;
}

export async function deadlinesForHouse(houseId: string, now = new Date()): Promise<HouseEvent[]> {
  const house = houseRef(houseId);
  const out: HouseEvent[] = [];

  // Chores past due.
  const due = await house.collection("choreTasks").where("status", "==", "todo").where("due", "<=", Timestamp.fromDate(now)).get();
  for (const t of due.docs) {
    const flagged = await db().runTransaction(async (tx) => {
      const snap = await tx.get(t.ref);
      const task = snap.data() as ChoreTaskDoc;
      if (task.status !== "todo") return false; // a late "done" won the race
      const chore = (await tx.get(house.collection("chores").doc(task.choreId))).data() as ChoreDoc | undefined;
      tx.update(t.ref, { status: "overdue" });
      if (chore?.kind === "rotation") {
        for (const uid of task.assigneeIds) {
          tx.set(house.collection("choreEvents").doc(), {
            choreId: task.choreId, taskId: t.id, type: "missed", memberId: uid, by: null, at: ts(now),
            batchId: `overdue_${t.id}`, photoPath: null, queueBefore: chore.queue, undone: false, flag: null,
          });
          bumpScore(tx, houseId, uid, "choresMissed", 1, now);
        }
        return true;
      }
      return false; // everyone kind: no marks; reminded next morning
    });
    if (flagged) out.push({ type: "choreOverdue", taskId: t.id });
  }

  // Bills with a deadline.
  const open = await house.collection("bills").where("status", "==", "open").get();
  for (const b of open.docs) {
    const bill = b.data() as BillDoc;
    const deadline = toDate(bill.deadline);
    if (!deadline) continue;
    const phase = deadlinePhase(deadline, now);
    if (phase === "before") continue;

    const unpaidOf = async () =>
      (await house.collection("shares").where("billId", "==", b.id).where("status", "==", "unpaid").get()).docs;

    if (phase === "remind" && !bill.remindedAt) {
      const unpaid = await unpaidOf();
      await b.ref.update({ remindedAt: ts(now) });
      if (unpaid.length) out.push({ type: "billReminder", billId: b.id, memberIds: unpaid.map((d) => d.get("memberId")) });
    }

    if (phase === "late" && !bill.lateProcessedAt) {
      const lateIds = await db().runTransaction(async (tx) => {
        const fresh = (await tx.get(b.ref)).data() as BillDoc;
        if (fresh.lateProcessedAt) return [];
        const unpaid = (await tx.get(house.collection("shares").where("billId", "==", b.id).where("status", "==", "unpaid"))).docs;
        tx.update(b.ref, { lateProcessedAt: ts(now) });
        for (const s of unpaid) {
          const share = s.data() as ShareDoc;
          tx.update(s.ref, { late: true });
          bumpScore(tx, houseId, share.memberId, "billsLate", 1, now);
        }
        return unpaid.map((s) => s.get("memberId") as string);
      });
      if (lateIds.length) out.push({ type: "billLate", billId: b.id, memberIds: lateIds });
    }
  }

  for (const e of out) await notify(houseId, e);
  return out;
}

export async function cleanupHouse(houseId: string, now = new Date()): Promise<{ photos: number; receipts: number; suggestions: number; scores: number }> {
  const house = houseRef(houseId);
  const bucket = getStorage().bucket();
  const del = (path: string) => bucket.file(path).delete().catch((e) => logger.warn("cleanup: delete failed", path, e.message));
  const counts = { photos: 0, receipts: 0, suggestions: 0, scores: 0 };

  // Proof photos older than 7 days (invariant 6).
  const oldEvents = await house.collection("choreEvents").where("at", "<", ts(new Date(now.getTime() - PHOTO_DAYS * DAY_MS))).get();
  for (const e of oldEvents.docs) {
    const path = e.get("photoPath") as string | null;
    if (!path) continue;
    await del(path);
    await e.ref.update({ photoPath: null });
    counts.photos++;
  }

  // Receipts 7 days after the bill settled.
  const settled = await house.collection("bills").where("status", "==", "settled")
    .where("settledAt", "<", ts(new Date(now.getTime() - PHOTO_DAYS * DAY_MS))).get();
  for (const b of settled.docs) {
    const withReceipts = await house.collection("shares").where("billId", "==", b.id).where("receiptPath", "!=", null).get();
    for (const s of withReceipts.docs) {
      await del(s.get("receiptPath"));
      await s.ref.update({ receiptPath: null });
      counts.receipts++;
    }
  }

  // Resolved suggestions a day later.
  const resolved = await house.collection("suggestions").where("status", "==", "resolved")
    .where("resolvedAt", "<", ts(new Date(now.getTime() - DAY_MS))).get();
  for (const s of resolved.docs) {
    await s.ref.delete();
    counts.suggestions++;
  }

  // Scores older than 12 months.
  const cutoff = new Date(now.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - SCORE_MONTHS);
  const oldScores = await house.collection("scores").where("month", "<", monthKey(cutoff)).get();
  for (const s of oldScores.docs) {
    await s.ref.delete();
    counts.scores++;
  }
  return counts;
}

/** Webhook de-duplication records older than a day (top level, all houses). */
export async function cleanupBotMessages(now = new Date()): Promise<number> {
  const old = await db().collection("botMessages").where("at", "<", ts(new Date(now.getTime() - DAY_MS))).get();
  await Promise.all(old.docs.map((d) => d.ref.delete()));
  return old.size;
}

/** Run `job` for every house, logging (not throwing) per-house failures. */
export async function forEachHouse(job: (houseId: string) => Promise<unknown>): Promise<void> {
  const houses = await db().collection("houses").select().get();
  for (const h of houses.docs) {
    try {
      await job(h.id);
    } catch (e) {
      logger.error("job failed for house", h.id, e);
    }
  }
}

