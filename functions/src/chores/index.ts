import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/v2";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onCall } from "firebase-functions/v2/https";
import { requireManager } from "../access";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { notify } from "../notify";
import { assignDueChores } from "./assign";
import { cleanupHousePhotos, markOverdue } from "./overdue";

const TZ = "Asia/Ho_Chi_Minh";

/** Run `job` for every house, logging per-house failures without stopping. */
async function forEachHouse(name: string, job: (houseId: string) => Promise<unknown>): Promise<void> {
  const houses = await getFirestore().collection("houses").select().get();
  for (const h of houses.docs) {
    try {
      logger.info(name, { houseId: h.id, result: await job(h.id) });
    } catch (e) {
      logger.error(`${name} failed`, { houseId: h.id, error: String(e) });
    }
  }
}

/** 08:00 every day: assign today's chores. */
export const runDaily = onSchedule({ schedule: "0 8 * * *", timeZone: TZ }, () =>
  forEachHouse("runDaily", (id) => assignDueChores(id, new Date())),
);

/** Every hour: flag chores past their due time. */
export const checkOverdue = onSchedule({ schedule: "0 * * * *", timeZone: TZ }, () =>
  forEachHouse("checkOverdue", (id) => markOverdue(id, new Date())),
);

/** 03:00 every day: delete proof photos older than 7 days. */
export const cleanupPhotos = onSchedule({ schedule: "0 3 * * *", timeZone: TZ }, () =>
  forEachHouse("cleanupPhotos", (id) => cleanupHousePhotos(id, new Date())),
);

/** A housemate reported a done chore as not done: tell the house. */
export const onTaskReported = onDocumentUpdated("houses/{houseId}/choreTasks/{taskId}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === "reported" || after.status !== "reported") return;
  const db = getFirestore();
  const [assignee, reporter] = await Promise.all([
    db.doc(`houses/${event.params.houseId}/members/${after.assigneeId}`).get(),
    db.doc(`houses/${event.params.houseId}/members/${after.reportedBy}`).get(),
  ]);
  await notify({
    houseId: event.params.houseId,
    to: [after.assigneeId],
    group: true,
    text: `${reporter.get("displayName")} says "${after.name}" was not done (${assignee.get("displayName")})`,
  });
});

/**
 * Manager-only: run today's chore jobs for their house now (assign due
 * chores, then flag overdue ones). Safe to repeat. Used after setting up
 * chores mid-day, and in the demo since the emulator never fires schedules.
 */
export const runChoresNow = onCall(async (req) => {
  const { houseId } = await requireManager(req);
  const now = new Date();
  const assigned = await assignDueChores(houseId, now);
  const overdue = await markOverdue(houseId, now);
  return { ...assigned, overdue };
});

