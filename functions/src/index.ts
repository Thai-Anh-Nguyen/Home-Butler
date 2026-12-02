/**
 * Cloud Functions entry point. Each operation from docs/architecture.md §4
 * is exported here as it is built.
 *
 * Layout:
 *   house/      createHouse, joinHouse
 *   chores/     runDaily, checkOverdue, cleanupPhotos, onTaskReported, runChoresNow
 *   bills/      confirmBill, onShareUpdated
 *   splitter/   pure bill split
 *   rotation/   pure chore rotation
 *   scheduled/  runDaily, checkOverdue, cleanupPhotos
 *   triggers/   onTaskReported, onShareUpdated
 *   notify/     the only module that talks to FCM or Zalo
 */
import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onRequest } from "firebase-functions/v2/https";

initializeApp();
setGlobalOptions({ region: "asia-southeast1", maxInstances: 5 });

export { createHouse, joinHouse } from "./house";
export { checkOverdue, cleanupPhotos, onTaskReported, runChoresNow, runDaily } from "./chores";
export { confirmBill, onShareUpdated } from "./bills";

/** Liveness check. */
export const health = onRequest((_req, res) => {
  res.json({ ok: true, service: "homebutler" });
});
