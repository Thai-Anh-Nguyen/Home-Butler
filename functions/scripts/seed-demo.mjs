// Reset the local emulators and seed a demo house. Emulator-only: it talks to
// 127.0.0.1 and the demo project, never to a real Firebase project.
//
//   npm run seed:demo      (from repo root, emulators running)
//
// Wipes Auth and Firestore in the emulator, then writes what createHouse /
// joinHouse / runDaily / confirmBill would have produced: four housemates,
// three chores with two weeks of history, and a settled October bill.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const PROJECT = "demo-homebutler";
const FIRESTORE = "127.0.0.1:8080";
const AUTH = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH;
process.env.GCLOUD_PROJECT = PROJECT;

const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
const { getAuth } = await import("firebase-admin/auth");
const { getFirestore, FieldValue, Timestamp } = await import("firebase-admin/firestore");
// The real splitter and rotation (run `npm run build` in functions/ first; `npm run emulators` does).
const { splitBill, sumItems } = require("../lib/splitter");
const { pickAssignee, localDate, dueAt, isDueOn } = require("../lib/rotation");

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

initializeApp({ projectId: PROJECT });
const auth = getAuth();
const db = getFirestore();
const dev = JSON.parse(readFileSync(new URL("../../firebase/dev-users.json", import.meta.url), "utf8"));
const HOUSE_ID = "demo-house";
const house = db.doc(`houses/${HOUSE_ID}`);
const manager = dev.users.find((u) => u.role === "manager");
const uids = dev.users.map((u) => u.uid);

// 2. Housemates and the house (as createHouse / joinHouse would write them).
await house.set({
  name: "Nhà chung",
  managerId: manager.uid,
  inviteCode: dev.inviteCode,
  zaloGroupId: null,
  qrImageUrl: null,
  createdAt: FieldValue.serverTimestamp(),
});
for (const [i, u] of dev.users.entries()) {
  await auth.createUser({ uid: u.uid, email: u.email, password: dev.password, displayName: u.name });
  await house.collection("members").doc(u.uid).set({
    displayName: u.name,
    role: u.role,
    fcmTokens: [],
    joinedAt: Timestamp.fromMillis(Date.now() - (60 - i) * 86_400_000),
  });
  await db.doc(`users/${u.uid}`).set({ houseId: HOUSE_ID });
}

// 3. Chores, with the last 13 days replayed through the real rotation.
const now = new Date();
const today = localDate(now);
const templates = {
  trash: { name: "Take out the trash", schedule: { type: "weekly", days: [...new Set([1, 3, 5, today.isoWeekday])].sort() } },
  bathroom: { name: "Clean the bathroom", schedule: { type: "weekly", days: [6] } },
  mop: { name: "Sweep and mop", schedule: { type: "monthly", day: 1 } },
};
const state = Object.fromEntries(Object.keys(templates).map((id) => [id, { rotation: uids, cursor: 0, owed: {} }]));

let n = 0;
for (let back = 13; back >= 1; back--) {
  const day = localDate(new Date(now.getTime() - back * 86_400_000));
  for (const [id, t] of Object.entries(templates)) {
    if (!isDueOn(t.schedule, day)) continue;
    const pick = pickAssignee(state[id], new Set());
    state[id] = pick.state;
    n++;
    // Mostly done on time; a couple missed so the monthly record means something.
    const status = n % 7 === 3 ? "overdue" : "done";
    await house.collection("choreTasks").doc(`${id}_${day.iso}`).set({
      templateId: id,
      name: t.name,
      date: day.iso,
      assigneeId: pick.assigneeId,
      due: Timestamp.fromDate(dueAt(day.iso)),
      status,
      photoUrl: null,
      createdAt: Timestamp.fromDate(dueAt(day.iso, 8)),
      ...(status === "done" ? { completedAt: Timestamp.fromDate(dueAt(day.iso, 20)) } : {}),
    });
  }
}
for (const [id, t] of Object.entries(templates)) {
  await house.collection("choreTemplates").doc(id).set({ ...t, ...state[id], active: true, dueHour: 22 });
}

// 4. October's bill, split by the real splitter, fully paid.
const items = [
  { label: "Rent", amount: 12_000_000, split: { type: "equal" } },
  { label: "Electricity", amount: 1_234_500, split: { type: "equal" } },
  { label: "Water", amount: 180_000, split: { type: "equal" } },
  { label: "Wifi", amount: 220_000, split: { type: "equal" } },
  { label: "Parking", amount: 120_000, split: { type: "perPerson", memberId: "phong" } },
];
const bill = house.collection("bills").doc("oct-2026");
await bill.set({ month: "2026-10", items, total: sumItems(items), status: "settled", createdBy: manager.uid, createdAt: FieldValue.serverTimestamp() });
for (const s of splitBill(items, uids, manager.uid)) {
  await house.collection("shares").doc(`${bill.id}_${s.memberId}`).set({ billId: bill.id, month: "2026-10", ...s, status: "paid" });
}

console.log(`Seeded "${HOUSE_ID}": ${dev.users.length} housemates, ${Object.keys(templates).length} chores, ${n} past tasks, 1 settled bill.`);
console.log(`Sign in as ${manager.email} (Manager) or any account in firebase/dev-users.json.`);
process.exit(0);
