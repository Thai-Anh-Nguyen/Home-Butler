// End-to-end check of the M2b operations through the real callables, as the
// real (emulator) users. Run after `npm run seed:demo`, emulators running:
//
//   node functions/scripts/e2e.mjs
//
// Walks a bill through create → paid → edit with a conflict → confirm →
// settle, and the on-call trash through done → flag → uphold, checking
// permissions on the way. Prints one line per check; exits 1 on any failure.
import { readFileSync } from "node:fs";

const PROJECT = "demo-homebutler";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = PROJECT;
const { initializeApp } = await import("firebase-admin/app");
const { getFirestore } = await import("firebase-admin/firestore");
initializeApp({ projectId: PROJECT });
const db = getFirestore();

const dev = JSON.parse(readFileSync(new URL("../../firebase/dev-users.json", import.meta.url), "utf8"));
const H = "demo-house";
const house = db.doc(`houses/${H}`);

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  if (!ok) failures++;
};

const tokens = {};
async function signIn(uid) {
  const u = dev.users.find((x) => x.uid === uid);
  const res = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: u.email, password: dev.password, returnSecureToken: true }),
  });
  const body = await res.json();
  if (!body.idToken) throw new Error(`sign-in failed for ${uid}: ${JSON.stringify(body)}. Did you run seed:demo?`);
  tokens[uid] = body.idToken;
}

/** Call a callable as `uid`. Returns { result } or { error: { status, message, details } }. */
async function call(uid, name, data = {}) {
  const res = await fetch(`http://127.0.0.1:5001/${PROJECT}/asia-southeast1/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[uid]}` },
    body: JSON.stringify({ data }),
  });
  return res.json();
}
const ok = async (uid, name, data) => {
  const r = await call(uid, name, data);
  if (r.error) throw new Error(`${uid} ${name} failed: ${r.error.message}`);
  return r.result;
};
const denied = async (label, uid, name, data, status) => {
  const r = await call(uid, name, data);
  check(label, r.error?.status === status, JSON.stringify(r.error ?? r.result));
};
const share = async (billId, uid) => (await house.collection("shares").doc(`${billId}_${uid}`).get()).data();

const [M, NHAT, PHONG, TOI] = ["thaianh", "nhat", "phong", "toi"];
for (const u of [M, NHAT, PHONG, TOI]) await signIn(u);
const everyone = [M, NHAT, PHONG, TOI];

// ---------------------------------------------------------------- bills
console.log("\nBills");
await denied("a member can't post a bill", NHAT, "saveBill", { title: "x", items: [{ label: "x", amount: 100, memberIds: everyone }], deadline: null }, "PERMISSION_DENIED");
await denied("a bad split is rejected with a readable reason", M, "saveBill", { title: "x", items: [{ label: "Parking", amount: 100, memberIds: [] }], deadline: null }, "INVALID_ARGUMENT");

// A second open bill already exists from the seed (bill 2); settle it so "paid" is unambiguous later.
await ok(M, "acceptPayment", { billNo: 2, memberId: "all" });

const posted = await ok(M, "saveBill", {
  title: "E2E bill",
  items: [
    { label: "Water", amount: 400_003, memberIds: everyone },
    { label: "Parking", amount: 97_200, memberIds: [M, PHONG, NHAT] },
  ],
  deadline: "default",
});
check("Manager posts a bill and it gets the next number", posted.saved && posted.no === 3, JSON.stringify(posted));
const billId = posted.billId;
const s0 = Object.fromEntries(await Promise.all(everyone.map(async (u) => [u, await share(billId, u)])));
check("split: leftover to the payee, parking only for the three ticked",
  s0[M].amount === 100_003 + 32_400 && s0[NHAT].amount === 100_000 + 32_400 && s0[PHONG].amount === 132_400 && s0[TOI].amount === 100_000,
  JSON.stringify(Object.fromEntries(everyone.map((u) => [u, s0[u].amount]))));
check("payee's own share starts paid, others unpaid", s0[M].status === "paid" && [NHAT, PHONG, TOI].every((u) => s0[u].status === "unpaid"));
const bill0 = (await house.collection("bills").doc(billId).get()).data();
const localDeadline = new Date(bill0.deadline.toDate().getTime() + 7 * 3_600_000); // house time
check("'default' deadline comes from house settings (the 5th, 16:00)", localDeadline.getUTCDate() === 5 && localDeadline.getUTCHours() === 16, localDeadline.toISOString());

const paid = await ok(NHAT, "markPaid", {});
check("'paid' with no number finds the only open bill", paid.no === 3 && (await share(billId, NHAT)).status === "pending");
await denied("saying 'paid' twice is refused", NHAT, "markPaid", {}, "FAILED_PRECONDITION");
await denied("a member can't accept payments", NHAT, "acceptPayment", { memberId: NHAT }, "NOT_FOUND");
await ok(M, "acceptPayment", { memberId: PHONG });
check("payee accepts straight from unpaid (Phong forgot to say)", (await share(billId, PHONG)).status === "paid");

// Edit: water was 40,000 more → everyone +10,000. Nhat (pending) and Phong (paid) conflict.
const edit = {
  billId, title: "E2E bill", deadline: "default",
  items: [
    { label: "Water", amount: 440_003, memberIds: everyone },
    { label: "Parking", amount: 97_200, memberIds: [M, PHONG, NHAT] },
  ],
};
const first = await ok(M, "saveBill", edit);
check("an edit with conflicts returns them and saves nothing",
  first.saved === false && first.conflicts.map((c) => c.memberId).sort().join() === [NHAT, PHONG].sort().join() &&
  (await share(billId, TOI)).amount === 100_000, JSON.stringify(first));
const second = await ok(M, "saveBill", { ...edit, confirmConflicts: true });
const s1 = Object.fromEntries(await Promise.all(everyone.map(async (u) => [u, await share(billId, u)])));
check("confirmed: conflicted shares reset to unpaid at the new amount", second.saved && s1[NHAT].status === "unpaid" && s1[NHAT].amount === 142_400 && s1[PHONG].status === "unpaid");
check("confirmed: unpaid Toi just takes the new amount; payee stays paid", s1[TOI].amount === 110_000 && s1[TOI].status === "unpaid" && s1[M].status === "paid");
const bill1 = (await house.collection("bills").doc(billId).get()).data();
check("history records each reset", bill1.history.some((h) => h.text.startsWith("Nhat: reset after edit, was pending 132,400đ")), JSON.stringify(bill1.history.map((h) => h.text)));

await ok(TOI, "markPaid", {});
const settle = await ok(M, "acceptPayment", { memberId: "all" });
check("'ok all' accepts everyone left and settles the bill", settle.settled && (await house.collection("bills").doc(billId).get()).get("status") === "settled");

// Delete: a bill with only the payee paid goes at once; one with payments needs confirmation.
const tmp = await ok(M, "saveBill", { title: "Snacks", items: [{ label: "Snacks", amount: 90_000, memberIds: everyone }], deadline: null });
await ok(NHAT, "markPaid", { billNo: tmp.no });
const del1 = await ok(M, "deleteBill", { billId: tmp.billId });
check("deleting a bill someone paid asks first", del1.deleted === false && del1.conflicts[0]?.memberId === NHAT);
const del2 = await ok(M, "deleteBill", { billId: tmp.billId, confirmConflicts: true });
check("confirmed delete removes the bill and its shares",
  del2.deleted && !(await house.collection("bills").doc(tmp.billId).get()).exists && !(await share(tmp.billId, NHAT)));

// Two open bills → "paid" without a number is ambiguous.
const a = await ok(M, "saveBill", { title: "A", items: [{ label: "A", amount: 4_000, memberIds: everyone }], deadline: null });
const b = await ok(M, "saveBill", { title: "B", items: [{ label: "B", amount: 4_000, memberIds: everyone }], deadline: null });
const amb = await call(TOI, "markPaid", {});
check("two open bills: 'paid' asks which one", amb.error?.details?.ambiguous?.join() === [a.no, b.no].join(), JSON.stringify(amb.error));
await ok(TOI, "markPaid", { billNo: b.no });
check("'paid 8' picks that bill", (await share(b.billId, TOI)).status === "pending");

// ---------------------------------------------------------------- chores
console.log("\nChores");
const trashSnap = (await house.collection("chores").where("keyword", "==", "trash").get()).docs[0];
const trashId = trashSnap.id;
const q0 = trashSnap.get("queue");
await denied("a member can't set up chores", NHAT, "saveChore", { name: "x", keyword: "dishes", kind: "onCall", memberIds: [NHAT] }, "PERMISSION_DENIED");
await denied("a keyword can't be a bot command", M, "saveChore", { name: "x", keyword: "paid", kind: "onCall", memberIds: [NHAT] }, "INVALID_ARGUMENT");

const coverer = q0[1];
const done = await ok(coverer, "markDone", { choreId: trashId });
const q1 = (await house.collection("chores").doc(trashId).get()).get("queue");
check("someone covering goes to the back; the one whose turn it was stays first",
  q1[0] === q0[0] && q1[q1.length - 1] === coverer && done.next === q0[0], `${q0} → ${q1}`);

await denied("you can't flag your own done", coverer, "flagDone", { choreId: trashId }, "FAILED_PRECONDITION");
const flagger = q0[0];
const flagged = await ok(flagger, "flagDone", { choreId: trashId });
await denied("a member can't resolve flags", flagger, "resolveFlag", { eventId: flagged.eventId, decision: "uphold" }, "PERMISSION_DENIED");
const scoreBefore = (await house.collection("scores").where("memberId", "==", coverer).get()).docs.reduce((s, d) => s + (d.get("choresMissed") ?? 0), 0);
await ok(M, "resolveFlag", { eventId: flagged.eventId, decision: "uphold" });
const q2 = (await house.collection("chores").doc(trashId).get()).get("queue");
const ev = (await house.collection("choreEvents").doc(flagged.eventId).get()).data();
const scoreAfter = (await house.collection("scores").where("memberId", "==", coverer).get()).docs.reduce((s, d) => s + (d.get("choresMissed") ?? 0), 0);
check("uphold restores the queue from before the done", JSON.stringify(q2) === JSON.stringify(q0), `${q0} vs ${q2}`);
check("uphold marks the done undone and the flag upheld", ev.undone === true && ev.flag.status === "upheld");
check("uphold gives the doer a missed mark", scoreAfter === scoreBefore + 1, `${scoreBefore} → ${scoreAfter}`);

await ok(q2[0], "markDone", { choreId: trashId });
await denied("a member can't undo", NHAT, "undoLast", { choreId: trashId }, "PERMISSION_DENIED");
await ok(M, "undoLast", { choreId: trashId });
const q3 = (await house.collection("chores").doc(trashId).get()).get("queue");
check("Manager undo restores the queue, no missed mark", JSON.stringify(q3) === JSON.stringify(q0));

const nudged = await ok(NHAT, "nudge", { choreId: trashId });
check("'trash full' targets the front of the queue", nudged.targetIds[0] === q0[0]);

// Everyone-chore: needs an open task; runNow creates today's if due. Make one due today.
const runNow = await ok(M, "runNow", {});
check("runNow runs the daily and deadline jobs", Array.isArray(runNow.events));

// ---------------------------------------------------------------- identity
console.log("\nZalo identity");
await denied("a member can't link Zalo accounts", NHAT, "linkZalo", { uid: NHAT, zaloUserId: "z-nhat" }, "PERMISSION_DENIED");
await house.collection("zaloUnknown").doc("z-nhat").set({ displayName: "Nguyễn Nhật" });
await ok(M, "linkZalo", { uid: NHAT, zaloUserId: "z-nhat" });
const nhat = (await house.collection("members").doc(NHAT).get()).data();
check("Manager links a Zalo account and it leaves the waiting list",
  nhat.zaloUserId === "z-nhat" && !(await house.collection("zaloUnknown").doc("z-nhat").get()).exists);
await denied("one Zalo account can't be linked to two people", M, "linkZalo", { uid: PHONG, zaloUserId: "z-nhat" }, "ALREADY_EXISTS");
await ok(M, "updateMember", { uid: PHONG, nickname: "Phong", mentionNames: ["Trương Phong"] });
await denied("a name can belong to one person only", M, "updateMember", { uid: TOI, nickname: "Toi", mentionNames: ["truong phong"] }, "ALREADY_EXISTS");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
