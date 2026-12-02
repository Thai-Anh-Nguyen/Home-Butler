/**
 * Creates today's ChoreTasks for a house (runDaily, architecture §4).
 *
 * Idempotent: the task id is `${templateId}_${date}`, so running twice on the
 * same day creates nothing new. Each template is assigned in its own
 * transaction together with its rotation state.
 */
import { FieldValue, Firestore, Timestamp, getFirestore } from "firebase-admin/firestore";
import { notify } from "../notify";
import { RotationState, Schedule, dueAt, isDueOn, localDate, pickAssignee } from "../rotation";

export interface AssignResult {
  created: number;
  /** Templates due today where everyone in the rotation was busy. */
  unassigned: string[];
}

export async function assignDueChores(houseId: string, now: Date, db: Firestore = getFirestore()): Promise<AssignResult> {
  const today = localDate(now);
  const house = db.doc(`houses/${houseId}`);

  const [templates, members, busy] = await Promise.all([
    house.collection("choreTemplates").get(),
    house.collection("members").get(),
    house.collection("busyWeeks").where("week", "==", today.isoWeek).get(),
  ]);
  const memberIds = new Set(members.docs.map((m) => m.id));
  const busyIds = new Set(busy.docs.map((b) => b.get("memberId") as string));

  const result: AssignResult = { created: 0, unassigned: [] };

  for (const t of templates.docs) {
    const schedule = t.get("schedule") as Schedule | undefined;
    if (t.get("active") === false || !schedule || !isDueOn(schedule, today)) continue;

    const taskRef = house.collection("choreTasks").doc(`${t.id}_${today.iso}`);
    const assignee = await db.runTransaction(async (tx) => {
      const [task, tmpl] = await Promise.all([tx.get(taskRef), tx.get(t.ref)]);
      if (task.exists) return undefined; // already assigned today

      const state: RotationState = {
        // Ignore uids of people who have left the house.
        rotation: ((tmpl.get("rotation") as string[]) ?? []).filter((uid) => memberIds.has(uid)),
        cursor: (tmpl.get("cursor") as number) ?? 0,
        owed: (tmpl.get("owed") as Record<string, number>) ?? {},
      };
      const pick = pickAssignee(state, busyIds);
      if (!pick.assigneeId) return null;

      tx.set(taskRef, {
        templateId: t.id,
        name: tmpl.get("name"),
        date: today.iso,
        assigneeId: pick.assigneeId,
        due: Timestamp.fromDate(dueAt(today.iso, (tmpl.get("dueHour") as number) ?? 22)),
        status: "todo",
        photoUrl: null,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(t.ref, { rotation: pick.state.rotation, cursor: pick.state.cursor, owed: pick.state.owed });
      return pick.assigneeId;
    });

    if (assignee === null) result.unassigned.push(t.get("name"));
    if (assignee) {
      result.created++;
      await notify({ houseId, to: [assignee], text: `${t.get("name")} today` });
    }
  }
  return result;
}
