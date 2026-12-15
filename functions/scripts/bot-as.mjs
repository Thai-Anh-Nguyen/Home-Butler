// Emulator helper: test the bot alone by talking as another housemate.
// Builds a fake Zalo message from that member and feeds it to the same handler
// as real messages; the bot's reply goes to the real test group. Emulator only.
//
//   npm run bot:as -- nhat "flag trash"
//
// A member with no Zalo account gets a fake one ("test-<uid>"), linked by the
// Manager through the real linkZalo. The group first sees "🧪 Nhat: flag trash"
// so the bot's reply makes sense on your phone.
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const PROJECT = "demo-homebutler";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GCLOUD_PROJECT = PROJECT;

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const [uid, ...words] = process.argv.slice(2);
const said = words.join(" ").trim();
if (!uid || !said) {
  console.error('Usage: npm run bot:as -- <member uid> "<command>"');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
const { getFirestore } = await import("firebase-admin/firestore");
initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
const { handleUpdate } = require("../lib/bot/handler");
const { linkZalo } = require("../lib/house/members");
const { sendText } = require("../lib/notify/zalo");

const HOUSE = process.env.HOUSE_ID || "demo-house";
const house = (await getFirestore().doc(`houses/${HOUSE}`).get()).data();
if (!house?.zaloGroupId) {
  console.error(`House "${HOUSE}" has no Zalo group. Run npm run seed:demo with ZALO_GROUP_ID in .env.`);
  process.exit(1);
}
const memberSnap = await getFirestore().doc(`houses/${HOUSE}/members/${uid}`).get();
if (!memberSnap.exists) {
  const all = await getFirestore().collection(`houses/${HOUSE}/members`).get();
  console.error(`No member "${uid}". Members: ${all.docs.map((d) => d.id).join(", ")}`);
  process.exit(1);
}
let zaloUserId = memberSnap.get("zaloUserId");
if (!zaloUserId) {
  zaloUserId = `test-${uid}`;
  await linkZalo({ uid: house.managerId, houseId: HOUSE }, { uid, zaloUserId });
}
const nickname = memberSnap.get("nickname");

const botName = process.env.ZALO_BOT_NAME?.trim() || "Bot butler";
const text = said.includes(`@${botName}`) ? said : `@${botName} ${said}`;
await sendText(house.zaloGroupId, `🧪 ${nickname}: ${said}`);

const out = await handleUpdate({
  event_name: "message.text.received",
  message: {
    message_id: `test-${randomUUID()}`,
    from: { id: zaloUserId, display_name: nickname },
    chat: { id: house.zaloGroupId, chat_type: "GROUP" },
    text,
  },
});
console.log(`${nickname}: ${said}\n  → ${out.status === "replied" ? (out.reply ?? "(group post)") : `ignored: ${out.why}`}`);
process.exit(0);
