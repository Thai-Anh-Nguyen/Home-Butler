/**
 * checkOverdue and cleanupPhotos (architecture §4).
 */
import { Firestore, Timestamp, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { notify } from "../notify";
import { localDate } from "../rotation";

export const PHOTO_RETENTION_DAYS = 7;

/** Mark a house's `todo` tasks past their due time as `overdue` and nudge. Returns how many. */
export async function markOverdue(houseId: string, now: Date, db: Firestore = getFirestore()): Promise<number> {
  const late = await db
    .collection(`houses/${houseId}/choreTasks`)
    .where("status", "==", "todo")
    .where("due", "<", Timestamp.fromDate(now))
    .get();

  let count = 0;
  for (const task of late.docs) {
    // Transaction so a "done" that lands at the same moment wins.
    const flagged = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(task.ref);
      if (fresh.get("status") !== "todo") return false;
      tx.update(task.ref, { status: "overdue", overdueAt: Timestamp.fromDate(now) });
      return true;
    });
    if (!flagged) continue;
    count++;
    const assignee = task.get("assigneeId") as string;
    const member = await db.doc(`houses/${houseId}/members/${assignee}`).get();
    await notify({
      houseId,
      to: [assignee],
      group: true,
      text: `${task.get("name")} is overdue (${member.get("displayName") ?? "someone"})`,
    });
  }
  return count;
}

/**
 * Delete proof and report photos for tasks older than the retention window,
 * and clear their URLs. Returns how many tasks were cleaned.
 */
export async function cleanupHousePhotos(houseId: string, now: Date, db: Firestore = getFirestore()): Promise<number> {
  const cutoff = localDate(new Date(now.getTime() - PHOTO_RETENTION_DAYS * 86_400_000)).iso;
  const old = await db.collection(`houses/${houseId}/choreTasks`).where("date", "<", cutoff).get();
  const bucket = getStorage().bucket();

  let count = 0;
  for (const task of old.docs) {
    if (!task.get("photoUrl") && !task.get("reportPhotoUrl")) continue;
    await bucket.deleteFiles({ prefix: `houses/${houseId}/proofs/${task.id}/` });
    await task.ref.update({ photoUrl: null, reportPhotoUrl: null, photosDeletedAt: Timestamp.fromDate(now) });
    count++;
  }
  return count;
}
