/**
 * Cloud Functions entry point. Each operation from docs/architecture.md §4
 * is exported here as it is built (PLAN steps 3–6).
 *
 * Layout:
 *   splitter/   pure bill split (step 5)
 *   rotation/   pure chore rotation (step 3)
 *   scheduled/  runDaily, checkOverdue, cleanupPhotos
 *   triggers/   onTaskReported, onShareUpdated
 *   notify/     the only module that talks to FCM or Zalo
 */
import { onRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";

setGlobalOptions({ region: "asia-southeast1", maxInstances: 5 });

/** Liveness check so the Functions emulator has something to load. */
export const health = onRequest((_req, res) => {
  res.json({ ok: true, service: "homebutler" });
});
