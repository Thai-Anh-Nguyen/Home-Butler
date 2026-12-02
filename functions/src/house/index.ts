/**
 * createHouse / joinHouse callables (architecture §4).
 *
 * Both run in a transaction that also writes users/{uid}.houseId, which is how
 * "a member belongs to exactly one house" is enforced. Clients cannot write
 * houses, members, or users docs directly (see firebase/firestore.rules).
 */
import { randomInt } from "node:crypto";
import { getFirestore, FieldValue, Transaction } from "firebase-admin/firestore";
import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";

// No 0/O/1/I/L: the code may be read aloud or typed from a screenshot.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 8;

export function newInviteCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

function requireUid(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  return req.auth.uid;
}

function requireText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new HttpsError("invalid-argument", `${field} is required.`);
  }
  const text = value.trim();
  if (text.length > max) throw new HttpsError("invalid-argument", `${field} is too long.`);
  return text;
}

async function assertNoHouse(tx: Transaction, uid: string): Promise<void> {
  const user = await tx.get(getFirestore().doc(`users/${uid}`));
  if (user.exists && user.get("houseId")) {
    throw new HttpsError("failed-precondition", "You already belong to a house.");
  }
}

export const createHouse = onCall(async (req) => {
  const uid = requireUid(req);
  const name = requireText(req.data?.name, "House name", 60);
  const displayName = requireText(req.data?.displayName, "Your name", 40);
  const db = getFirestore();
  const house = db.collection("houses").doc();

  await db.runTransaction(async (tx) => {
    await assertNoHouse(tx, uid);
    tx.set(house, {
      name,
      managerId: uid,
      inviteCode: newInviteCode(),
      zaloGroupId: null,
      qrImagePath: null,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(house.collection("members").doc(uid), {
      displayName,
      role: "manager",
      fcmTokens: [],
      joinedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.doc(`users/${uid}`), { houseId: house.id });
  });

  return { houseId: house.id };
});

export const joinHouse = onCall(async (req) => {
  const uid = requireUid(req);
  const code = requireText(req.data?.inviteCode, "Invite code", 20).toUpperCase();
  const displayName = requireText(req.data?.displayName, "Your name", 40);
  const db = getFirestore();

  const houseId = await db.runTransaction(async (tx) => {
    await assertNoHouse(tx, uid);
    const found = await tx.get(db.collection("houses").where("inviteCode", "==", code).limit(1));
    if (found.empty) throw new HttpsError("not-found", "That invite code doesn't match a house.");
    const house = found.docs[0].ref;
    tx.set(house.collection("members").doc(uid), {
      displayName,
      role: "member",
      fcmTokens: [],
      joinedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.doc(`users/${uid}`), { houseId: house.id });
    return house.id;
  });

  return { houseId };
});
