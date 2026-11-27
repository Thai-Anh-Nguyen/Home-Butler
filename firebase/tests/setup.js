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

/** Seed two houses as the Admin SDK (createHouse/joinHouse) would. */
export async function seed(env) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const put = (path, data) => setDoc(doc(db, path), data);

    await put(`houses/${HOUSE}`, { name: "Our house", managerId: MANAGER, inviteCode: "abc" });
    for (const [uid, role] of [[MANAGER, "manager"], [ALICE, "member"], [BOB, "member"]]) {
      await put(`houses/${HOUSE}/members/${uid}`, { displayName: uid, role, fcmTokens: [] });
    }
    await put(`houses/${OTHER_HOUSE}`, { name: "Other", managerId: STRANGER, inviteCode: "xyz" });
    await put(`houses/${OTHER_HOUSE}/members/${STRANGER}`, { displayName: "s", role: "manager", fcmTokens: [] });

    await put(`houses/${HOUSE}/choreTasks/todoAlice`, { assigneeId: ALICE, status: "todo" });
    await put(`houses/${HOUSE}/choreTasks/overdueAlice`, { assigneeId: ALICE, status: "overdue" });
    await put(`houses/${HOUSE}/choreTasks/doneAlice`, { assigneeId: ALICE, status: "done", photoUrl: "p.jpg" });

    await put(`houses/${HOUSE}/bills/nov`, { month: "2026-11", total: 1000, status: "confirmed" });
    await put(`houses/${HOUSE}/shares/aliceUnpaid`, { billId: "nov", memberId: ALICE, amount: 250, status: "unpaid" });
    await put(`houses/${HOUSE}/shares/alicePending`, { billId: "nov", memberId: ALICE, amount: 250, status: "pending" });

    await put(`houses/${HOUSE}/rules/r1`, { text: "Quiet after 23:00", status: "published", authorId: MANAGER });
  });
}

/** Firestore client acting as `uid` (or unauthenticated when null). */
export function as(env, uid) {
  return (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
}

export function storageAs(env, uid) {
  return (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
}
