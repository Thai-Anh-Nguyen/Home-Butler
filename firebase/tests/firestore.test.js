import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { ALICE, BOB, HOUSE, MANAGER, OTHER_HOUSE, STRANGER, as, createEnv, seed } from "./setup.js";

let env;
beforeAll(async () => { env = await createEnv(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await seed(env); });

const h = (p = "") => `houses/${HOUSE}${p}`;

describe("house isolation (invariant 4)", () => {
  it("members read their own house", async () => {
    await assertSucceeds(getDoc(doc(as(env, ALICE), h())));
    await assertSucceeds(getDocs(collection(as(env, ALICE), h("/members"))));
  });

  it("a member of another house reads nothing here", async () => {
    const db = as(env, STRANGER);
    await assertFails(getDoc(doc(db, h())));
    await assertFails(getDocs(collection(db, h("/members"))));
    await assertFails(getDocs(collection(db, h("/choreTasks"))));
    await assertFails(getDocs(collection(db, h("/shares"))));
    await assertFails(getDocs(collection(db, h("/rules"))));
  });

  it("signed-out users read nothing", async () => {
    await assertFails(getDoc(doc(as(env, null), h())));
  });

  it("nobody creates houses or members from the client", async () => {
    await assertFails(setDoc(doc(as(env, ALICE), "houses/new"), { managerId: ALICE }));
    await assertFails(setDoc(doc(as(env, STRANGER), h(`/members/${STRANGER}`)), { role: "member" }));
    await assertFails(setDoc(doc(as(env, MANAGER), h("/members/newbie")), { role: "member" }));
  });
});

describe("house and members", () => {
  it("Manager edits house settings but cannot hand off ownership", async () => {
    await assertSucceeds(updateDoc(doc(as(env, MANAGER), h()), { name: "New name" }));
    await assertFails(updateDoc(doc(as(env, MANAGER), h()), { managerId: ALICE }));
  });

  it("Manager sets the payment QR link", async () => {
    await assertSucceeds(updateDoc(doc(as(env, MANAGER), h()), { qrImageUrl: "https://example.test/qr.png" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h()), { qrImageUrl: "https://example.test/mine.png" }));
  });

  it("members cannot edit house settings", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h()), { name: "Mine now" }));
  });

  it("members edit their own profile but not their role or others", async () => {
    await assertSucceeds(updateDoc(doc(as(env, ALICE), h(`/members/${ALICE}`)), { displayName: "Alice" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h(`/members/${ALICE}`)), { role: "manager" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h(`/members/${BOB}`)), { displayName: "x" }));
  });

  it("nobody deletes members from the client", async () => {
    await assertFails(deleteDoc(doc(as(env, ALICE), h(`/members/${BOB}`))));
    await assertFails(deleteDoc(doc(as(env, MANAGER), h(`/members/${BOB}`))));
  });
});

describe("users index", () => {
  it("a user reads only their own users doc and never writes it", async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `users/${ALICE}`), { houseId: HOUSE }));
    await assertSucceeds(getDoc(doc(as(env, ALICE), `users/${ALICE}`)));
    await assertFails(getDoc(doc(as(env, BOB), `users/${ALICE}`)));
    await assertFails(setDoc(doc(as(env, ALICE), `users/${ALICE}`), { houseId: OTHER_HOUSE }));
  });
});

describe("rules (invariant 3: only the Manager publishes)", () => {
  it("any member suggests a rule", async () => {
    await assertSucceeds(addDoc(collection(as(env, ALICE), h("/rules")),
      { text: "Wash up", status: "suggested", authorId: ALICE }));
  });

  it("a member cannot publish or suggest as someone else", async () => {
    await assertFails(addDoc(collection(as(env, ALICE), h("/rules")),
      { text: "x", status: "published", authorId: ALICE }));
    await assertFails(addDoc(collection(as(env, ALICE), h("/rules")),
      { text: "x", status: "suggested", authorId: BOB }));
  });

  it("only the Manager publishes, edits, or deletes", async () => {
    await assertSucceeds(addDoc(collection(as(env, MANAGER), h("/rules")),
      { text: "x", status: "published", authorId: MANAGER }));
    await assertFails(updateDoc(doc(as(env, ALICE), h("/rules/r1")), { text: "changed" }));
    await assertSucceeds(updateDoc(doc(as(env, MANAGER), h("/rules/r1")), { text: "changed" }));
    await assertFails(deleteDoc(doc(as(env, ALICE), h("/rules/r1"))));
  });
});

describe("chores", () => {
  it("only the Manager writes chore templates", async () => {
    const t = { name: "Trash", frequency: { perWeek: 3 }, rotation: [ALICE, BOB, MANAGER] };
    await assertFails(setDoc(doc(as(env, ALICE), h("/choreTemplates/trash")), t));
    await assertSucceeds(setDoc(doc(as(env, MANAGER), h("/choreTemplates/trash")), t));
  });

  it("members mark only their own busy weeks", async () => {
    await assertSucceeds(addDoc(collection(as(env, ALICE), h("/busyWeeks")), { memberId: ALICE, week: "2026-W49" }));
    await assertFails(addDoc(collection(as(env, ALICE), h("/busyWeeks")), { memberId: BOB, week: "2026-W49" }));
  });

  it("clients cannot create tasks", async () => {
    await assertFails(setDoc(doc(as(env, MANAGER), h("/choreTasks/new")), { assigneeId: ALICE, status: "todo" }));
  });

  it("assignee completes a todo or overdue task with a photo", async () => {
    const db = as(env, ALICE);
    await assertSucceeds(updateDoc(doc(db, h("/choreTasks/todoAlice")), { status: "done", photoUrl: "a.jpg" }));
    await assertSucceeds(updateDoc(doc(db, h("/choreTasks/overdueAlice")), { status: "done", photoUrl: "b.jpg" }));
  });

  it("completion needs a photo and the assignee", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h("/choreTasks/todoAlice")), { status: "done" }));
    await assertFails(updateDoc(doc(as(env, BOB), h("/choreTasks/todoAlice")), { status: "done", photoUrl: "a.jpg" }));
  });

  it("assignee cannot reassign or un-overdue a task", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h("/choreTasks/todoAlice")), { assigneeId: BOB }));
    await assertFails(updateDoc(doc(as(env, ALICE), h("/choreTasks/overdueAlice")), { status: "todo" }));
  });

  it("another housemate reports a done task with a photo", async () => {
    await assertSucceeds(updateDoc(doc(as(env, BOB), h("/choreTasks/doneAlice")),
      { status: "reported", reportedBy: BOB, reportPhotoUrl: "r.jpg" }));
  });

  it("cannot report own task, without photo, or as someone else", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h("/choreTasks/doneAlice")),
      { status: "reported", reportedBy: ALICE, reportPhotoUrl: "r.jpg" }));
    await assertFails(updateDoc(doc(as(env, BOB), h("/choreTasks/doneAlice")),
      { status: "reported", reportedBy: BOB }));
    await assertFails(updateDoc(doc(as(env, BOB), h("/choreTasks/doneAlice")),
      { status: "reported", reportedBy: MANAGER, reportPhotoUrl: "r.jpg" }));
  });
});

describe("bills and shares (invariants 3 and 5)", () => {
  it("clients never write bills", async () => {
    await assertFails(setDoc(doc(as(env, MANAGER), h("/bills/dec")), { total: 1 }));
    await assertFails(updateDoc(doc(as(env, MANAGER), h("/bills/nov")), { total: 1 }));
  });

  it("members can see all shares in their house", async () => {
    await assertSucceeds(getDocs(collection(as(env, BOB), h("/shares"))));
  });

  it("owner marks own share paid (unpaid -> pending)", async () => {
    await assertSucceeds(updateDoc(doc(as(env, ALICE), h("/shares/aliceUnpaid")), { status: "pending" }));
  });

  it("nobody else marks it paid, and the amount cannot change", async () => {
    await assertFails(updateDoc(doc(as(env, BOB), h("/shares/aliceUnpaid")), { status: "pending" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h("/shares/aliceUnpaid")), { status: "pending", amount: 1 }));
  });

  it("owner cannot accept their own payment or skip a step", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h("/shares/alicePending")), { status: "paid" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h("/shares/aliceUnpaid")), { status: "paid" }));
  });

  it("only the Manager accepts (pending -> paid), and never from unpaid", async () => {
    await assertFails(updateDoc(doc(as(env, MANAGER), h("/shares/aliceUnpaid")), { status: "paid" }));
    await assertSucceeds(updateDoc(doc(as(env, MANAGER), h("/shares/alicePending")), { status: "paid" }));
  });

  it("Manager of another house cannot accept", async () => {
    await assertFails(updateDoc(doc(as(env, STRANGER), h("/shares/alicePending")), { status: "paid" }));
  });
});

describe("bill jobs", () => {
  const job = { status: "pending", imagePath: `houses/${HOUSE}/bills/j1/bill.jpg`, billType: "electricity" };

  it("only the Manager queues and reads jobs", async () => {
    await assertFails(addDoc(collection(as(env, ALICE), h("/billJobs")), job));
    await assertSucceeds(addDoc(collection(as(env, MANAGER), h("/billJobs")), job));
    await assertFails(getDocs(collection(as(env, ALICE), h("/billJobs"))));
  });

  it("the client cannot pre-fill results", async () => {
    await assertFails(addDoc(collection(as(env, MANAGER), h("/billJobs")), { ...job, status: "read" }));
    await assertFails(addDoc(collection(as(env, MANAGER), h("/billJobs")), { ...job, total: 1 }));
  });
});

describe("catch-all", () => {
  it("unknown top-level paths are denied", async () => {
    await assertFails(setDoc(doc(as(env, ALICE), "users/alice"), { houseId: HOUSE }));
    await assertFails(getDoc(doc(as(env, STRANGER), `houses/${OTHER_HOUSE}/secret/x`)));
  });
});
