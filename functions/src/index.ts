/**
 * Cloud Functions entry point. Each operation from docs/architecture.md §5
 * is exported here as it is built.
 *
 * Layout (see architecture §7):
 *   model.ts    Firestore document shapes
 *   splitter/   pure: bill items with member ticks → shares
 *   reconcile/  pure: bill edit → share changes and conflicts
 *   queue/      pure: the chore queue rule
 *   schedule/   pure: house time, schedules, deadlines
 *   house/      createHouse, joinHouse
 *   chores/, bills/, rules/, bot/  (M2b/M3)
 *   notify/     the only module that sends to FCM or Zalo
 */
import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";
import { onRequest } from "firebase-functions/v2/https";

initializeApp();
setGlobalOptions({ region: "asia-southeast1", maxInstances: 5 });

export { createHouse, joinHouse } from "./house";

/** Liveness check. */
export const health = onRequest((_req, res) => {
  res.json({ ok: true, service: "homebutler" });
});
