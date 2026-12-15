/**
 * Chore operations (architecture §3.2, §5). Called by callables and the bot.
 *
 * - On-call chores have no tasks: "done" applies the queue rule.
 * - Scheduled kinds have a task per due date (`{choreId}_{YYYY-MM-DD}`);
 *   "done" completes the open task.
 * - Every done/missed is a choreEvent; one markDone call writes one batch,
 *   and undo/uphold revert from the saved queue.
 */
import { randomUUID } from "node:crypto";
import { DocumentReference, FieldValue, Transaction } from "firebase-admin/firestore";
import { Actor, OpError, assertManager, db, houseRef, loadMembers, optionalPath, requireText, ts } from "../ops";
import { ChoreDoc, ChoreEventDoc, ChoreKind, ChoreTaskDoc, Schedule } from "../model";
import { afterDone, currentTurn, syncQueue } from "../queue";
import { monthKey } from "../schedule";
import { notify } from "../notify";

/** Words the bot uses as commands; a chore keyword can't be one of them. */
export const RESERVED_KEYWORDS = ["paid", "ok", "okay", "bill", "bills", "turns", "turn", "help", "flag", "undo", "all", "done", "full"];
const KEYWORD = /^[a-z][a-z0-9-]{1,19}$/;

const chores = (houseId: string) => houseRef(houseId).collection("chores");
const tasks = (houseId: string) => houseRef(houseId).collection("choreTasks");
const events = (houseId: string) => houseRef(houseId).collection("choreEvents");
const scoreRef = (houseId: string, uid: string, now: Date) =>
  houseRef(houseId).collection("scores").doc(`${uid}_${monthKey(now)}`);

export type ScoreField = "choresDone" | "choresMissed" | "billsLate";

/** Add `by` to a member's monthly score inside a transaction. */
export function bumpScore(tx: Transaction, houseId: string, uid: string, field: ScoreField, by: number, now: Date): void {
  tx.set(
    scoreRef(houseId, uid, now),
    { memberId: uid, month: monthKey(now), [field]: FieldValue.increment(by) },
    { merge: true },
  );
}

// ---------------------------------------------------------------------------
// Setup (Manager)

export interface SaveChoreInput {
  choreId?: string;
  name: string;
  keyword: string;
  kind: ChoreKind;
  /** Members in this chore, in their starting turn order for a new chore. */
  memberIds: string[];
  schedule?: Schedule | null;
  dueHour?: number | null;
  remindAfterDays?: number | null;
}

function validSchedule(kind: ChoreKind, schedule: Schedule | null | undefined): Schedule | null {
  if (kind === "onCall") return null;
  if (!schedule) throw new OpError("invalid-argument", "A scheduled chore needs a schedule.");
  if (schedule.type === "weekly") {
    if (kind === "everyone") throw new OpError("invalid-argument", "An everyone chore is monthly.");
    const days = [...new Set(schedule.days)].sort();
    if (days.length === 0 || days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) {
      throw new OpError("invalid-argument", "Pick at least one weekday.");
    }
    return { type: "weekly", days };
  }
  if (schedule.type === "monthly") {
    if (!Number.isInteger(schedule.day) || schedule.day < 1 || schedule.day > 31) {
      throw new OpError("invalid-argument", "The day of the month must be 1–31.");
    }
    return { type: "monthly", day: schedule.day };
  }
  throw new OpError("invalid-argument", "Unknown schedule.");
}

export async function saveChore(actor: Actor, input: SaveChoreInput): Promise<{ choreId: string }> {
  await assertManager(actor);
  const name = requireText(input.name, "Chore name", 40);
  const keyword = requireText(input.keyword, "Keyword", 20).toLowerCase();
  if (!KEYWORD.test(keyword)) throw new OpError("invalid-argument", "The keyword is one word: letters, digits or -, 2–20 long.");
  if (RESERVED_KEYWORDS.includes(keyword)) throw new OpError("invalid-argument", `"${keyword}" is a bot command. Pick another keyword.`);
  if (!["onCall", "rotation", "everyone"].includes(input.kind)) throw new OpError("invalid-argument", "Unknown chore kind.");
  const schedule = validSchedule(input.kind, input.schedule);
  const dueHour = input.kind === "onCall" ? null : (input.dueHour ?? 22);
  if (dueHour !== null && (!Number.isInteger(dueHour) || dueHour < 0 || dueHour > 23)) {
    throw new OpError("invalid-argument", "The due hour must be 0–23.");
  }
  const remindAfterDays = input.kind === "onCall" ? (input.remindAfterDays ?? null) : null;
  if (remindAfterDays !== null && (!Number.isInteger(remindAfterDays) || remindAfterDays < 1 || remindAfterDays > 60)) {
    throw new OpError("invalid-argument", "Remind after 1–60 days, or leave it off.");
  }

  const houseMembers = new Set((await loadMembers(actor.houseId)).map((m) => m.uid));
  const memberIds = [...new Set(input.memberIds ?? [])];
  if (memberIds.length === 0) throw new OpError("invalid-argument", "Pick at least one person.");
  if (memberIds.some((id) => !houseMembers.has(id))) throw new OpError("invalid-argument", "Someone picked isn't in the house.");

  const ref = input.choreId ? chores(actor.houseId).doc(input.choreId) : chores(actor.houseId).doc();
  await db().runTransaction(async (tx) => {
    const clash = await tx.get(chores(actor.houseId).where("keyword", "==", keyword).where("active", "==", true));
    if (clash.docs.some((d) => d.id !== ref.id)) throw new OpError("already-exists", `Another chore already uses "${keyword}".`);
    const existing = await tx.get(ref);
    if (input.choreId && !existing.exists) throw new OpError("not-found", "That chore doesn't exist.");
    const old = existing.data() as ChoreDoc | undefined;
    const doc: ChoreDoc = {
      name,
      keyword,
      kind: input.kind,
      // Existing members keep their turn; new ones join at the back (invariant 5).
      queue: syncQueue(old?.queue ?? [], memberIds),
      schedule,
      dueHour,
      remindAfterDays,
      lastDoneAt: old?.lastDoneAt ?? null,
      lastRemindedAt: old?.lastRemindedAt ?? null,
      active: true,
    };
    tx.set(ref, doc);
  });
  return { choreId: ref.id };
}

/** Retire a chore: it stops appearing and being scheduled; its history stays. */
export async function deleteChore(actor: Actor, input: { choreId: string }): Promise<void> {
  await assertManager(actor);
  const ref = chores(actor.houseId).doc(String(input.choreId));
  if (!(await ref.get()).exists) throw new OpError("not-found", "That chore doesn't exist.");
  await ref.update({ active: false });
}

// ---------------------------------------------------------------------------
// Doing chores

export interface MarkDoneInput {
  choreId: string;
  photoPath?: string | null;
  /** everyone kind: members who didn't take part (they get a missed mark). */
  absentIds?: string[];
}

export interface MarkDoneResult {
  kind: ChoreKind;
  /** Whose turn it is now (on-call and rotation). */
  next: string | null;
  doneIds: string[];
  absentIds: string[];
}

async function activeChore(tx: Transaction, houseId: string, choreId: string): Promise<{ ref: DocumentReference; chore: ChoreDoc }> {
  const ref = chores(houseId).doc(String(choreId));
  const snap = await tx.get(ref);
  if (!snap.exists || !snap.get("active")) throw new OpError("not-found", "That chore doesn't exist.");
  return { ref, chore: snap.data() as ChoreDoc };
}

/** The latest open (todo or overdue) task of a scheduled chore. */
async function openTask(tx: Transaction, houseId: string, choreId: string) {
  const snap = await tx.get(
    tasks(houseId).where("choreId", "==", choreId).where("status", "in", ["todo", "overdue"]).orderBy("date", "desc").limit(1),
  );
  return snap.empty ? null : { ref: snap.docs[0].ref, task: snap.docs[0].data() as ChoreTaskDoc };
}

function newEvent(e: Omit<ChoreEventDoc, "undone" | "flag">): ChoreEventDoc {
  return { ...e, undone: false, flag: null };
}

export async function markDone(actor: Actor, input: MarkDoneInput, now = new Date()): Promise<MarkDoneResult> {
  const photoPath = optionalPath(input.photoPath, actor.houseId, "proofs");
  const batchId = randomUUID();
  const at = ts(now);
  const h = actor.houseId;

  return db().runTransaction(async (tx) => {
    const { ref, chore } = await activeChore(tx, h, input.choreId);
    const base = { choreId: ref.id, by: actor.uid, at, batchId, photoPath, queueBefore: chore.queue };

    if (chore.kind === "onCall") {
      const queue = afterDone(chore.queue, actor.uid);
      tx.update(ref, { queue, lastDoneAt: at });
      tx.set(events(h).doc(), newEvent({ ...base, taskId: null, type: "done", memberId: actor.uid }));
      bumpScore(tx, h, actor.uid, "choresDone", 1, now);
      return { kind: chore.kind, next: currentTurn(queue), doneIds: [actor.uid], absentIds: [] };
    }

    const open = await openTask(tx, h, ref.id);
    if (!open) throw new OpError("failed-precondition", `${chore.name} isn't due right now.`);

    if (chore.kind === "rotation") {
      const queue = afterDone(chore.queue, actor.uid);
      tx.update(ref, { queue });
      tx.update(open.ref, { status: "done", doneBy: actor.uid, doneAt: at });
      tx.set(events(h).doc(), newEvent({ ...base, taskId: open.ref.id, type: "done", memberId: actor.uid }));
      bumpScore(tx, h, actor.uid, "choresDone", 1, now);
      return { kind: chore.kind, next: currentTurn(queue), doneIds: [actor.uid], absentIds: [] };
    }

    // everyone: one person marks it for all, unticking anyone absent.
    const absentIds = [...new Set(input.absentIds ?? [])];
    if (absentIds.some((id) => !open.task.assigneeIds.includes(id))) {
      throw new OpError("invalid-argument", "Someone unticked isn't part of this chore.");
    }
    const doneIds = open.task.assigneeIds.filter((id) => !absentIds.includes(id));
    if (doneIds.length === 0) throw new OpError("invalid-argument", "Nobody is left ticked. If nobody did it, leave it open.");
    tx.update(open.ref, { status: "done", doneBy: actor.uid, doneAt: at, absentIds });
    for (const uid of doneIds) {
      tx.set(events(h).doc(), newEvent({ ...base, taskId: open.ref.id, type: "done", memberId: uid }));
      bumpScore(tx, h, uid, "choresDone", 1, now);
    }
    for (const uid of absentIds) {
      tx.set(events(h).doc(), newEvent({ ...base, taskId: open.ref.id, type: "missed", memberId: uid, photoPath: null }));
      bumpScore(tx, h, uid, "choresMissed", 1, now);
    }
    return { kind: chore.kind, next: null, doneIds, absentIds };
  });
}

/** "trash full": tag whoever's turn it is. */
export async function nudge(actor: Actor, input: { choreId: string }): Promise<{ targetIds: string[] }> {
  const snap = await chores(actor.houseId).doc(String(input.choreId)).get();
  if (!snap.exists || !snap.get("active")) throw new OpError("not-found", "That chore doesn't exist.");
  const chore = snap.data() as ChoreDoc;
  let targetIds: string[];
  if (chore.kind === "onCall") {
    targetIds = chore.queue.slice(0, 1);
  } else {
    const open = await tasks(actor.houseId)
      .where("choreId", "==", snap.id).where("status", "in", ["todo", "overdue"]).orderBy("date", "desc").limit(1).get();
    if (open.empty) throw new OpError("failed-precondition", `${chore.name} isn't due right now.`);
    targetIds = (open.docs[0].data() as ChoreTaskDoc).assigneeIds;
  }
  if (targetIds.length === 0) throw new OpError("failed-precondition", `Nobody is in ${chore.name}.`);
  await notify(actor.houseId, { type: "choreNudge", choreId: snap.id, targetIds, reason: "full" });
  return { targetIds };
}

// ---------------------------------------------------------------------------
// Flags and undo

/** The latest done that hasn't been undone, for "flag trash" / "undo trash". */
export async function latestDone(houseId: string, choreId: string): Promise<{ id: string; event: ChoreEventDoc } | null> {
  const snap = await events(houseId).where("choreId", "==", choreId).where("undone", "==", false).orderBy("at", "desc").limit(10).get();
  const doc = snap.docs.find((d) => d.get("type") === "done");
  return doc ? { id: doc.id, event: doc.data() as ChoreEventDoc } : null;
}

export async function flag(actor: Actor, input: { eventId?: string; choreId?: string }, now = new Date()): Promise<{ eventId: string }> {
  let eventId = input.eventId;
  if (!eventId) {
    const latest = input.choreId ? await latestDone(actor.houseId, String(input.choreId)) : null;
    if (!latest) throw new OpError("not-found", "There's no done to flag.");
    eventId = latest.id;
  }
  const ref = events(actor.houseId).doc(String(eventId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new OpError("not-found", "That done doesn't exist.");
    const e = snap.data() as ChoreEventDoc;
    if (e.type !== "done" || e.undone) throw new OpError("failed-precondition", "Only a done that still stands can be flagged.");
    if (e.memberId === actor.uid) throw new OpError("failed-precondition", "You can't flag your own done.");
    if (e.flag?.status === "open") throw new OpError("failed-precondition", "It's already flagged.");
    tx.update(ref, { flag: { by: actor.uid, at: ts(now), status: "open" } });
  });
  await notify(actor.houseId, { type: "flagRaised", eventId: ref.id });
  return { eventId: ref.id };
}

/**
 * Revert a batch of events (all events one markDone wrote). Restores the queue
 * if this batch is the chore's latest; otherwise the doer goes to the front,
 * since it's their turn again. Reopens the task. `missed` = upheld flag.
 */
async function revertBatch(tx: Transaction, houseId: string, eventRef: DocumentReference, missed: boolean, actorUid: string, now: Date) {
  const e = (await tx.get(eventRef)).data() as ChoreEventDoc;
  const batch = await tx.get(events(houseId).where("batchId", "==", e.batchId));
  const { ref: choreRef, chore } = await activeChore(tx, houseId, e.choreId);
  const latest = await tx.get(
    events(houseId).where("choreId", "==", e.choreId).where("undone", "==", false).orderBy("at", "desc").limit(1),
  );
  const taskSnap = e.taskId ? await tx.get(tasks(houseId).doc(e.taskId)) : null;

  // Reads done; now writes.
  for (const d of batch.docs) {
    const be = d.data() as ChoreEventDoc;
    if (be.undone) continue;
    tx.update(d.ref, { undone: true });
    bumpScore(tx, houseId, be.memberId, be.type === "done" ? "choresDone" : "choresMissed", -1, now);
  }
  if (chore.kind !== "everyone") {
    const isLatest = !latest.empty && latest.docs[0].get("batchId") === e.batchId;
    const queue = isLatest ? e.queueBefore : [e.memberId, ...chore.queue.filter((id) => id !== e.memberId)];
    tx.update(choreRef, { queue: syncQueue(queue, chore.queue) });
  }
  if (taskSnap?.exists) {
    const task = taskSnap.data() as ChoreTaskDoc;
    const due = (task.due as { toDate(): Date }).toDate();
    tx.update(taskSnap.ref, { status: now >= due ? "overdue" : "todo", doneBy: null, doneAt: null, absentIds: [] });
  }
  const at = ts(now);
  tx.set(events(houseId).doc(), newEvent({
    choreId: e.choreId, taskId: e.taskId, type: "undo", memberId: e.memberId, by: actorUid, at,
    batchId: randomUUID(), photoPath: null, queueBefore: chore.queue,
  }));
  if (missed) {
    tx.set(events(houseId).doc(), newEvent({
      choreId: e.choreId, taskId: e.taskId, type: "missed", memberId: e.memberId, by: actorUid, at,
      batchId: randomUUID(), photoPath: null, queueBefore: chore.queue,
    }));
    bumpScore(tx, houseId, e.memberId, "choresMissed", 1, now);
  }
}

export async function resolveFlag(
  actor: Actor,
  input: { eventId: string; decision: "dismiss" | "uphold" },
  now = new Date(),
): Promise<void> {
  await assertManager(actor);
  if (input.decision !== "dismiss" && input.decision !== "uphold") throw new OpError("invalid-argument", "Dismiss or uphold.");
  const ref = events(actor.houseId).doc(String(input.eventId));
  await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const e = snap.data() as ChoreEventDoc | undefined;
    if (!e || e.flag?.status !== "open") throw new OpError("failed-precondition", "There's no open flag on that.");
    if (input.decision === "uphold") {
      if (e.undone) throw new OpError("failed-precondition", "That done was already undone.");
      // Uphold only this member's done, not everyone in the batch.
      const choreSnap = await tx.get(chores(actor.houseId).doc(e.choreId));
      if ((choreSnap.data() as ChoreDoc | undefined)?.kind === "everyone") {
        tx.update(ref, { undone: true, flag: { ...e.flag, status: "upheld" } });
        bumpScore(tx, actor.houseId, e.memberId, "choresDone", -1, now);
        bumpScore(tx, actor.houseId, e.memberId, "choresMissed", 1, now);
        tx.set(events(actor.houseId).doc(), newEvent({
          choreId: e.choreId, taskId: e.taskId, type: "missed", memberId: e.memberId, by: actor.uid, at: ts(now),
          batchId: randomUUID(), photoPath: null, queueBefore: e.queueBefore,
        }));
        return;
      }
      await revertBatch(tx, actor.houseId, ref, true, actor.uid, now);
    }
    tx.update(ref, { flag: { ...e.flag, status: input.decision === "uphold" ? "upheld" : "dismissed" } });
  });
  await notify(actor.houseId, { type: "flagResolved", eventId: ref.id, decision: input.decision });
}

/** Manager: undo the last done of a chore (no missed mark). */
export async function undoLast(actor: Actor, input: { choreId: string }, now = new Date()): Promise<{ memberId: string }> {
  await assertManager(actor);
  const latest = await latestDone(actor.houseId, String(input.choreId));
  if (!latest) throw new OpError("not-found", "There's nothing to undo.");
  await db().runTransaction(async (tx) => {
    await revertBatch(tx, actor.houseId, events(actor.houseId).doc(latest.id), false, actor.uid, now);
  });
  return { memberId: latest.event.memberId };
}

