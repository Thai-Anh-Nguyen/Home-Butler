// Run the Zalo bot locally against the emulators: long-poll Zalo's getUpdates
// and feed each message to the same handler the deployed webhook uses.
// Replies go to the real Zalo group linked to the house.
//
//   npm run bot:poll          (emulators running, functions built)
//
// Zalo can't reach a laptop, so this replaces the webhook locally. Polling and
// a webhook can't both be active: if a webhook is set, this stops and says so.
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const PROJECT = "demo-homebutler";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GCLOUD_PROJECT = PROJECT;

const root = new URL("../../", import.meta.url);
const envFile = new URL(".env", root);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
const token = process.env.ZALO_BOT_TOKEN;
if (!token) {
  console.error("ZALO_BOT_TOKEN is missing from .env.");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
const { handleUpdate } = require("../lib/bot/handler");

const api = (method, body) =>
  fetch(`https://bot-api.zaloplatforms.com/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  }).then((r) => r.json());

const me = await api("getMe");
if (!me.ok) {
  console.error(`The token didn't work: ${me.description ?? "unknown error"}`);
  process.exit(1);
}
console.log(`Polling as "${me.result.display_name}". Mention it in the test group. Ctrl+C to stop.`);

for (;;) {
  let res;
  try {
    res = await api("getUpdates", { timeout: 30 });
  } catch (e) {
    console.error("getUpdates failed:", e.message);
    await new Promise((r) => setTimeout(r, 3000));
    continue;
  }
  if (!res.ok) {
    if (res.error_code === 408) continue; // no message within the timeout
    console.error(`getUpdates: ${res.error_code} ${res.description}`);
    if (/webhook/i.test(res.description ?? "")) process.exit(1);
    await new Promise((r) => setTimeout(r, 3000));
    continue;
  }
  const updates = Array.isArray(res.result) ? res.result : [res.result];
  for (const u of updates) {
    const m = u.message ?? {};
    try {
      const out = await handleUpdate(u);
      const who = m.from?.display_name ?? "?";
      const said = m.text ?? `[${u.event_name}]`;
      console.log(`${who}: ${said}\n  → ${out.status === "replied" ? (out.reply ?? "(group post)") : `ignored: ${out.why}`}`);
    } catch (e) {
      console.error("handler failed:", e);
    }
  }
}
