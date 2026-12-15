import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

export const HOUSE = "house1";
export const OTHER_HOUSE = "house2";
export const MANAGER = "manager";
export const ALICE = "alice";
export const BOB = "bob";
export const STRANGER = "stranger"; // member of OTHER_HOUSE only

export async function createEnv() {
  return initializeTestEnvironment({
    projectId: "demo-homebutler",
    firestore: {
      rules: readFileSync(here("../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
    storage: {
      rules: readFileSync(here("../storage.rules"), "utf8"),
      host: "127.0.0.1",
      port: 9199,
    },
  });
}

export const SETTINGS = { billDeadlineDay: 5, billDeadlineTime: "16:00", timeZone: "Asia/Ho_Chi_Minh" };

/** Seed two houses as the functions (createHouse/joinHouse and the operations) would. */
export async function seed(env) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const put = (path, data) => setDoc(doc(db, path), data);
    const member = (displayName, role) => ({
      displayName, nickname: displayName, role, fcmTokens: [], zaloUserId: null, mentionNames: [],
    });

    await put(`houses/${HOUSE}`, {
      name: "Our house", managerId: MANAGER, inviteCode: "abc", qrImagePath: null,
      zaloGroupId: null, settings: SETTINGS, nextBillNo: 2,
    });
    for (const [uid, role] of [[MANAGER, "manager"], [ALICE, "member"], [BOB, "member"]]) {
      await put(`houses/${HOUSE}/members/${uid}`, member(uid, role));
    }
    await put(`houses/${OTHER_HOUSE}`, {
      name: "Other", managerId: STRANGER, inviteCode: "xyz", qrImagePath: null,
      zaloGroupId: null, settings: SETTINGS, nextBillNo: 1,
    });
    await put(`houses/${OTHER_HOUSE}/members/${STRANGER}`, member("s", "manager"));

    await put(`houses/${HOUSE}/zaloUnknown/z1`, { displayName: "Someone" });
    await put(`houses/${HOUSE}/chores/trash`, { name: "Trash", keyword: "trash", kind: "onCall", queue: [ALICE, BOB, MANAGER], active: true });
    await put(`houses/${HOUSE}/choreTasks/mop_2026-12-02`, { choreId: "mop", assigneeIds: [ALICE], status: "todo" });
    await put(`houses/${HOUSE}/choreEvents/e1`, { choreId: "trash", type: "done", memberId: ALICE, flag: null });
    await put(`houses/${HOUSE}/scores/${ALICE}_2026-12`, { memberId: ALICE, month: "2026-12", choresDone: 1, choresMissed: 0, billsLate: 0 });

    await put(`houses/${HOUSE}/bills/b1`, { no: 1, title: "House bill", payeeId: MANAGER, total: 1000, status: "open" });
    await put(`houses/${HOUSE}/shares/b1_${ALICE}`, { billId: "b1", memberId: ALICE, amount: 500, status: "unpaid", late: false });

    await put(`houses/${HOUSE}/rules/r1`, { order: 1, text: "Quiet after 23:00" });
    await put(`houses/${HOUSE}/suggestions/sAlice`, { ruleId: "r1", authorId: ALICE, text: "Make it 22:00", status: "open", resolvedAt: null });
    await put(`houses/${HOUSE}/suggestions/sBob`, { ruleId: null, authorId: BOB, text: "Add a guest rule", status: "open", resolvedAt: null });
  });
}

/** Firestore client acting as `uid` (or unauthenticated when null). */
export function as(env, uid) {
  return (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
}

export function storageAs(env, uid) {
  return (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
}
