// Emulator helper until the app's "Link Zalo accounts" screen exists (M4):
// list who wrote to the bot but isn't linked, or link one as the Manager would.
// Runs the real linkZalo operation (Manager-only checks included).
//
//   npm run zalo:link                 list senders waiting to be linked
//   npm run zalo:link -- <uid> <n>    link waiting sender number n to member <uid>
import { createRequire } from "node:module";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = "demo-homebutler";
const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
const { getFirestore } = await import("firebase-admin/firestore");
initializeApp({ projectId: "demo-homebutler" });
const { linkZalo } = require("../lib/house/members");

const HOUSE = process.env.HOUSE_ID || "demo-house";
const house = getFirestore().doc(`houses/${HOUSE}`);
const managerId = (await house.get()).get("managerId");
const waiting = (await house.collection("zaloUnknown").orderBy("lastSeenAt").get()).docs;
const members = (await house.collection("members").get()).docs;

const [uid, n] = process.argv.slice(2);
if (!uid) {
  console.log(waiting.length ? "Waiting to be linked:" : "Nobody is waiting. Mention the bot in the group first.");
  waiting.forEach((d, i) => console.log(`  ${i + 1}. ${d.get("displayName")}`));
  console.log(`Members: ${members.map((m) => `${m.id}${m.get("zaloUserId") ? " (linked)" : ""}`).join(", ")}`);
  console.log("Link with: npm run zalo:link -- <member uid> <number>");
  process.exit(0);
}
const pick = waiting[Number(n) - 1];
if (!pick) {
  console.error(`No waiting sender number ${n}.`);
  process.exit(1);
}
await linkZalo({ uid: managerId, houseId: HOUSE }, { uid, zaloUserId: pick.id });
console.log(`Linked ${pick.get("displayName")} → ${uid}.`);
process.exit(0);
