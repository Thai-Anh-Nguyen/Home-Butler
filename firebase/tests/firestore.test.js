import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { ALICE, BOB, HOUSE, MANAGER, SETTINGS, STRANGER, as, createEnv, seed } from "./setup.js";

let env;
beforeAll(async () => { env = await createEnv(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); await seed(env); });

const h = (p = "") => `houses/${HOUSE}${p}`;

describe("house isolation (invariant 3)", () => {
  it("members read their own house", async () => {
    await assertSucceeds(getDoc(doc(as(env, ALICE), h())));
    await assertSucceeds(getDocs(collection(as(env, ALICE), h("/members"))));
  });

  it("a member of another house reads nothing here", async () => {
    const db = as(env, STRANGER);
    await assertFails(getDoc(doc(db, h())));
    for (const c of ["members", "chores", "choreTasks", "choreEvents", "scores", "bills", "shares", "rules", "suggestions"]) {
      await assertFails(getDocs(collection(db, h(`/${c}`))));
    }
  });

  it("signed-out users read nothing", async () => {
    await assertFails(getDoc(doc(as(env, null), h())));
    await assertFails(getDocs(collection(as(env, null), h("/rules"))));
  });

  it("nobody creates houses or members from the client", async () => {
    await assertFails(setDoc(doc(as(env, ALICE), "houses/new"), { managerId: ALICE }));
    await assertFails(setDoc(doc(as(env, STRANGER), h(`/members/${STRANGER}`)), { role: "member" }));
    await assertFails(setDoc(doc(as(env, MANAGER), h("/members/newbie")), { role: "member" }));
  });
});

describe("house settings (invariant 2)", () => {
  it("Manager edits the name, QR and settings", async () => {
    const db = as(env, MANAGER);
    await assertSucceeds(updateDoc(doc(db, h()), { name: "New name" }));
    await assertSucceeds(updateDoc(doc(db, h()), { qrImagePath: `houses/${HOUSE}/qr/qr.png` }));
    await assertFails(updateDoc(doc(db, h()), { qrImagePath: "houses/house2/qr/qr.png" }));
    await assertFails(updateDoc(doc(db, h()), { qrImagePath: "https://example.test/qr.png" }));
    await assertSucceeds(updateDoc(doc(db, h()), { settings: { ...SETTINGS, billDeadlineDay: 31, billDeadlineTime: "09:30" } }));
  });

  it("rejects invalid settings", async () => {
    const db = as(env, MANAGER);
    for (const bad of [
      { ...SETTINGS, billDeadlineDay: 0 },
      { ...SETTINGS, billDeadlineDay: 32 },
      { ...SETTINGS, billDeadlineDay: "5" },
      { ...SETTINGS, billDeadlineTime: "4pm" },
      { ...SETTINGS, billDeadlineTime: "24:00" },
      { ...SETTINGS, timeZone: "Asia/Tokyo" },
      { ...SETTINGS, extra: true },
    ]) {
      await assertFails(updateDoc(doc(db, h()), { settings: bad }));
    }
    await assertFails(updateDoc(doc(db, h()), { name: "" }));
  });

  it("ownership, the Zalo group and the bill counter never change from the client", async () => {
    const db = as(env, MANAGER);
    await assertFails(updateDoc(doc(db, h()), { managerId: ALICE }));
    await assertFails(updateDoc(doc(db, h()), { zaloGroupId: "zgr-1" }));
    await assertFails(updateDoc(doc(db, h()), { nextBillNo: 99 }));
  });

  it("members cannot edit house settings", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h()), { name: "Mine now" }));
    await assertFails(updateDoc(doc(as(env, ALICE), h()), { settings: { ...SETTINGS, billDeadlineDay: 28 } }));
  });
});

describe("members and Zalo identity (invariant 7)", () => {
  it("members edit their own display name and push tokens", async () => {
    await assertSucceeds(updateDoc(doc(as(env, ALICE), h(`/members/${ALICE}`)), { displayName: "Alice" }));
    await assertSucceeds(updateDoc(doc(as(env, ALICE), h(`/members/${ALICE}`)), { fcmTokens: ["t1"] }));
  });

  it("nobody sets role, nickname or Zalo fields from the client, not even the Manager", async () => {
    for (const uid of [ALICE, MANAGER]) {
      const db = as(env, uid);
      const self = doc(db, h(`/members/${uid}`));
      await assertFails(updateDoc(self, { role: uid === MANAGER ? "member" : "manager" }));
      await assertFails(updateDoc(self, { nickname: "Boss" }));
      await assertFails(updateDoc(self, { zaloUserId: "123" }));
      await assertFails(updateDoc(self, { mentionNames: ["Alice"] }));
    }
    await assertFails(updateDoc(doc(as(env, MANAGER), h(`/members/${ALICE}`)), { zaloUserId: "123" }));
  });

  it("members cannot edit each other", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h(`/members/${BOB}`)), { displayName: "x" }));
  });

  it("nobody deletes members from the client", async () => {
    await assertFails(deleteDoc(doc(as(env, MANAGER), h(`/members/${ALICE}`))));
  });

  it("only the Manager sees senders waiting to be linked; nobody writes them", async () => {
    await assertSucceeds(getDocs(collection(as(env, MANAGER), h("/zaloUnknown"))));
    await assertFails(getDocs(collection(as(env, ALICE), h("/zaloUnknown"))));
    await assertFails(setDoc(doc(as(env, MANAGER), h("/zaloUnknown/z2")), { displayName: "x" }));
  });

  it("the function-only lookups are closed to clients", async () => {
    await assertFails(getDoc(doc(as(env, MANAGER), "zaloGroups/zgr-1")));
    await assertFails(setDoc(doc(as(env, MANAGER), "zaloGroups/zgr-1"), { houseId: HOUSE }));
    await assertFails(setDoc(doc(as(env, ALICE), "botMessages/m1"), { at: 1 }));
  });
});

describe("users index", () => {
  it("a user reads only their own users doc and never writes it", async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), `users/${ALICE}`), { houseId: HOUSE }));
    await assertSucceeds(getDoc(doc(as(env, ALICE), `users/${ALICE}`)));
    await assertFails(getDoc(doc(as(env, BOB), `users/${ALICE}`)));
    await assertFails(setDoc(doc(as(env, ALICE), `users/${ALICE}`), { houseId: "other" }));
  });
});

describe("chores, bills and scores are written only by functions (invariants 2, 4, 5)", () => {
  const readOnly = [
    ["chores", "/chores/trash", { queue: [BOB, ALICE, MANAGER] }],
    ["chore tasks", "/choreTasks/mop_2026-12-02", { status: "done" }],
    ["chore events", "/choreEvents/e1", { flag: { by: BOB, status: "open" } }],
    ["scores", `/scores/${ALICE}_2026-12`, { choresDone: 99 }],
    ["bills", "/bills/b1", { total: 1 }],
    ["shares", `/shares/b1_${ALICE}`, { status: "pending" }],
  ];

  it.each(readOnly)("members read %s", async (_name, path) => {
    await assertSucceeds(getDoc(doc(as(env, ALICE), h(path))));
  });

  it.each(readOnly)("nobody updates, creates or deletes %s from the client", async (_name, path, change) => {
    for (const uid of [ALICE, MANAGER]) {
      const db = as(env, uid);
      await assertFails(updateDoc(doc(db, h(path)), change));
      await assertFails(setDoc(doc(db, h(`${path}-new`)), change));
      await assertFails(deleteDoc(doc(db, h(path))));
    }
  });

  it("a member cannot mark their own share paid directly (it goes through markPaid)", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h(`/shares/b1_${ALICE}`)), { status: "pending" }));
  });

  it("bill jobs are closed until Gemini reading (M6)", async () => {
    await assertFails(addDoc(collection(as(env, MANAGER), h("/billJobs")), { status: "pending" }));
  });
});

describe("house rules (invariant 2: the Manager writes them)", () => {
  it("Manager adds, edits, reorders and deletes rules", async () => {
    const db = as(env, MANAGER);
    await assertSucceeds(setDoc(doc(db, h("/rules/r2")), { order: 2, text: "Lock the gate", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, h("/rules/r1")), { text: "Quiet after 22:00", order: 3 }));
    await assertSucceeds(deleteDoc(doc(db, h("/rules/r2"))));
  });

  it("rejects malformed rules", async () => {
    const db = as(env, MANAGER);
    await assertFails(setDoc(doc(db, h("/rules/r3")), { order: "1", text: "x" }));
    await assertFails(setDoc(doc(db, h("/rules/r3")), { order: 1, text: "" }));
    await assertFails(setDoc(doc(db, h("/rules/r3")), { order: 1, text: "x", status: "published" }));
  });

  it("members read rules but cannot write them", async () => {
    const db = as(env, ALICE);
    await assertSucceeds(getDocs(collection(db, h("/rules"))));
    await assertFails(setDoc(doc(db, h("/rules/r9")), { order: 9, text: "My rule" }));
    await assertFails(updateDoc(doc(db, h("/rules/r1")), { text: "Changed" }));
    await assertFails(deleteDoc(doc(db, h("/rules/r1"))));
  });
});

describe("suggestions", () => {
  const suggestion = (over = {}) => ({
    ruleId: "r1", authorId: ALICE, text: "Make it 22:00", status: "open", createdAt: serverTimestamp(), resolvedAt: null, ...over,
  });

  it("any member suggests on a rule or on General", async () => {
    const db = as(env, ALICE);
    await assertSucceeds(addDoc(collection(db, h("/suggestions")), suggestion()));
    await assertSucceeds(addDoc(collection(db, h("/suggestions")), suggestion({ ruleId: null })));
  });

  it("cannot suggest as someone else, pre-resolved, empty, or on a missing rule", async () => {
    const db = as(env, ALICE);
    await assertFails(addDoc(collection(db, h("/suggestions")), suggestion({ authorId: BOB })));
    await assertFails(addDoc(collection(db, h("/suggestions")), suggestion({ status: "resolved" })));
    await assertFails(addDoc(collection(db, h("/suggestions")), suggestion({ text: "" })));
    await assertFails(addDoc(collection(db, h("/suggestions")), suggestion({ ruleId: "nope" })));
    await assertFails(addDoc(collection(as(env, STRANGER), h("/suggestions")), suggestion({ authorId: STRANGER })));
  });

  it("only the Manager resolves, and only open → resolved", async () => {
    await assertFails(updateDoc(doc(as(env, ALICE), h("/suggestions/sAlice")), { status: "resolved", resolvedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as(env, MANAGER), h("/suggestions/sAlice")), { text: "Edited by Manager" }));
    await assertSucceeds(updateDoc(doc(as(env, MANAGER), h("/suggestions/sAlice")), { status: "resolved", resolvedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(as(env, MANAGER), h("/suggestions/sAlice")), { status: "open" }));
  });

  it("the author withdraws their own open suggestion; nobody else can", async () => {
    await assertFails(deleteDoc(doc(as(env, ALICE), h("/suggestions/sBob"))));
    await assertFails(deleteDoc(doc(as(env, MANAGER), h("/suggestions/sBob"))));
    await assertSucceeds(deleteDoc(doc(as(env, BOB), h("/suggestions/sBob"))));
  });
});

describe("catch-all", () => {
  it("unknown paths are denied", async () => {
    await assertFails(setDoc(doc(as(env, ALICE), "anything/x"), { a: 1 }));
    await assertFails(setDoc(doc(as(env, MANAGER), h("/whatever/x")), { a: 1 }));
  });
});
