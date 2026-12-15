// Reset the local emulators and seed a demo house. Emulator-only: it talks to
// 127.0.0.1 and the demo project, never to a real Firebase project.
//
//   npm run seed:demo      (from repo root, emulators running, functions built)
//
// Wipes Auth and Firestore in the emulator, writes the house and housemates as
// createHouse/joinHouse would, then builds the rest through the REAL
// operations (saveChore, markDone, saveBill, markPaid, acceptPayment, the
// daily and deadline jobs) replayed over the last three weeks.
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const PROJECT = "demo-homebutler";
const FIRESTORE = "127.0.0.1:8080";
const AUTH = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH;
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GCLOUD_PROJECT = PROJECT;

const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
const { getAuth } = await import("firebase-admin/auth");
const { getFirestore, Timestamp } = await import("firebase-admin/firestore");

// 1. Reset the emulators.
for (const url of [
  `http://${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
  `http://${AUTH}/emulator/v1/projects/${PROJECT}/accounts`,
]) {
  const res = await fetch(url, { method: "DELETE" }).catch((e) => ({ ok: false, statusText: e.message }));
  if (!res.ok) {
    console.error(`Could not reset the emulator (${url}): ${res.statusText}. Is \`npm run emulators\` running?`);
    process.exit(1);
  }
}

initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
// The real operations (run `npm run build` in functions/ first; `npm run emulators` does).
// Their notify() logs are silenced here; they'd be bot posts in real use.
const quiet = { log: console.log, info: console.info };
console.info = () => {};
const chores = require("../lib/chores/ops");
const bills = require("../lib/bills/ops");
const jobs = require("../lib/jobs");
const { DEFAULT_SETTINGS } = require("../lib/model");

const auth = getAuth();
const db = getFirestore();
const root = new URL("../../", import.meta.url);
const dev = JSON.parse(readFileSync(new URL("firebase/dev-users.json", root), "utf8"));
const env = existsSync(new URL(".env", root))
  ? Object.fromEntries(readFileSync(new URL(".env", root), "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]))
  : {};

const HOUSE_ID = "demo-house";
const house = db.doc(`houses/${HOUSE_ID}`);
const manager = dev.users.find((u) => u.role === "manager");
const [M, NHAT, PHONG, TOI] = ["thaianh", "nhat", "phong", "toi"];
const as = (uid) => ({ uid, houseId: HOUSE_ID });
const DAY = 86_400_000;
const now = new Date();
/** House-local (UTC+7) instant `daysAgo` days back at `hour`:`min`. */
const at = (daysAgo, hour, min = 0) => {
  const local = new Date(now.getTime() + 7 * 3_600_000 - daysAgo * DAY);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour - 7, min));
};

// 2. House and housemates, as createHouse / joinHouse write them.
const groupId = env.ZALO_GROUP_ID || null;
await house.set({
  name: "Nhà chung",
  managerId: manager.uid,
  inviteCode: dev.inviteCode,
  qrImagePath: null,
  zaloGroupId: groupId,
  settings: { ...DEFAULT_SETTINGS },
  nextBillNo: 1,
  createdAt: Timestamp.fromDate(at(60, 9)),
});
if (groupId) await db.doc(`zaloGroups/${groupId}`).set({ houseId: HOUSE_ID });
// Payee QR for bill posts: a local QR image if there is one (git-ignored folder).
const qrFile = new URL("docs/Bill example/QR code.jpeg", root);
if (existsSync(qrFile)) {
  const { getStorage } = await import("firebase-admin/storage");
  const path = `houses/${HOUSE_ID}/qr/qr.jpg`;
  await getStorage().bucket().file(path).save(readFileSync(qrFile), { contentType: "image/jpeg" });
  await house.update({ qrImagePath: path });
}
for (const [i, u] of dev.users.entries()) {
  await auth.createUser({ uid: u.uid, email: u.email, password: dev.password, displayName: u.name });
  await house.collection("members").doc(u.uid).set({
    displayName: u.name,
    nickname: u.name,
    role: u.role,
    fcmTokens: [],
    zaloUserId: null,
    mentionNames: [],
    joinedAt: Timestamp.fromDate(at(60 - i, 9)),
  });
  await db.doc(`users/${u.uid}`).set({ houseId: HOUSE_ID });
}

// 3. Chores: one of each kind.
const everyone = [NHAT, PHONG, TOI, M];
const { choreId: trash } = await chores.saveChore(as(M), {
  name: "Take out the trash", keyword: "trash", kind: "onCall", memberIds: everyone,
});
const { choreId: mop } = await chores.saveChore(as(M), {
  name: "Sweep and mop", keyword: "mop", kind: "rotation", memberIds: [PHONG, TOI, NHAT, M],
  schedule: { type: "weekly", days: [6] }, dueHour: 22,
});
await chores.saveChore(as(M), {
  name: "Monthly deep clean", keyword: "clean", kind: "everyone", memberIds: everyone,
  schedule: { type: "monthly", day: 1 }, dueHour: 20,
});

// 4. Replay the last 21 days through the real jobs and operations.
let mopWeek = 0;
for (let back = 21; back >= 1; back--) {
  await jobs.dailyForHouse(HOUSE_ID, at(back, 8));

  // Trash fills up every two or three days; whoever's turn mostly does it,
  // sometimes someone covers (they go to the back, the other keeps their turn).
  if (back % 3 !== 0) {
    const queue = (await db.doc(`houses/${HOUSE_ID}/chores/${trash}`).get()).get("queue");
    const doer = back % 5 === 0 ? queue[1] : queue[0];
    await chores.markDone(as(doer), { choreId: trash }, at(back, 21));
  }

  const tasks = await house.collection("choreTasks").where("date", "==", at(back, 12).toISOString().slice(0, 10)).get();
  for (const t of tasks.docs) {
    const task = t.data();
    if (task.choreId === mop) {
      mopWeek++;
      if (mopWeek === 2) continue; // one week nobody mopped: overdue + a missed mark
      await chores.markDone(as(task.assigneeIds[0]), { choreId: mop }, at(back, 19));
    } else {
      // Deep clean: Toi was away.
      await chores.markDone(as(M), { choreId: t.get("choreId"), absentIds: [TOI] }, at(back, 18));
    }
  }
  await jobs.deadlinesForHouse(HOUSE_ID, at(back, 23));
}
// One flag for the Manager to resolve: Phong says the last trash wasn't really done.
const lastTrash = await chores.latestDone(HOUSE_ID, trash);
if (lastTrash && lastTrash.event.memberId !== PHONG) await chores.flag(as(PHONG), { eventId: lastTrash.id }, at(1, 22));

// 5. Bills: last month's settled; this month's open, past its deadline.
const items = (parking) => [
  { label: "Rent", amount: 9_500_000, memberIds: everyone },
  { label: "Electricity", amount: 1_103_751, memberIds: everyone },
  { label: "Water", amount: 200_000, memberIds: everyone },
  { label: "Management fee", amount: 404_470, memberIds: everyone },
  { label: "Waste collection", amount: 24_840, memberIds: everyone },
  { label: "Parking", amount: 97_200, memberIds: parking },
];
const monthName = (d) => d.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

const old = await bills.saveBill(as(M), {
  title: `House bill: ${monthName(at(40, 10))}`, items: items([M, PHONG, NHAT]), deadline: at(39, 16).toISOString(),
}, at(40, 10));
await bills.markPaid(as(NHAT), { billNo: old.no }, at(40, 12));
await bills.acceptPayment(as(M), { billNo: old.no, memberId: "all" }, at(39, 15));

const cur = await bills.saveBill(as(M), {
  title: `House bill: ${monthName(at(10, 10))}`, items: items([M, PHONG, NHAT]), deadline: at(9, 16).toISOString(),
}, at(10, 10));
await bills.markPaid(as(PHONG), { billNo: cur.no }, at(10, 13));
await bills.acceptPayment(as(M), { billNo: cur.no, memberId: PHONG }, at(10, 14));
await bills.markPaid(as(NHAT), { billNo: cur.no }, at(9, 11));
await jobs.deadlinesForHouse(HOUSE_ID, at(9, 10)); // deadline-day reminder (Toi)
await jobs.deadlinesForHouse(HOUSE_ID, at(9, 17)); // past 16:00: Toi is late

// 6. House rules and two suggestions.
const rules = ["Quiet after 23:00 on weekdays.", "Guests staying overnight: tell the group first.", "Clean the kitchen right after cooking."];
for (const [i, text] of rules.entries()) {
  await house.collection("rules").doc(`r${i + 1}`).set({ order: i + 1, text, updatedAt: Timestamp.fromDate(at(30, 20)) });
}
await house.collection("suggestions").add({ ruleId: "r1", authorId: NHAT, text: "Make it 22:30 on exam weeks?", status: "open", createdAt: Timestamp.fromDate(at(3, 21)), resolvedAt: null });
await house.collection("suggestions").add({ ruleId: null, authorId: PHONG, text: "Add a rule for the shared fridge.", status: "open", createdAt: Timestamp.fromDate(at(2, 21)), resolvedAt: null });

Object.assign(console, quiet);
const count = async (c) => (await house.collection(c).count().get()).data().count;
console.log(
  `Seeded "${HOUSE_ID}": ${dev.users.length} housemates, 3 chores (${await count("choreEvents")} history events, ${await count("choreTasks")} tasks), ` +
  `bills ${old.no} (settled) and ${cur.no} (open, Toi late), ${rules.length} rules.` +
  (groupId ? ` Linked to Zalo group ${groupId}.` : " No ZALO_GROUP_ID in .env, so no Zalo group linked."),
);
console.log(`Sign in as ${manager.email} (Manager) or any account in firebase/dev-users.json.`);
process.exit(0);
