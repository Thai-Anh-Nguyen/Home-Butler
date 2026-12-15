/**
 * Manager-only member and Zalo identity operations (architecture §3.1, §6).
 *
 * Zalo ids and mention names are written only here, after checking the caller
 * is the Manager. The webhook trusts only the Zalo sender id it receives.
 */
import { FieldValue } from "firebase-admin/firestore";
import { Actor, OpError, assertManager, db, houseRef, loadMembers, requireText } from "../ops";
import { normalizeName } from "../names";

const MAX_MENTION_NAMES = 5;

export interface UpdateMemberInput {
  uid: string;
  nickname: string;
  mentionNames?: string[];
}

/** Set a member's command nickname and the "@…" names the bot matches. */
export async function updateMember(actor: Actor, input: UpdateMemberInput): Promise<void> {
  await assertManager(actor);
  const nickname = requireText(input.nickname, "Nickname", 30);
  const mentionNames = (input.mentionNames ?? []).map((n) => requireText(n, "Mention name", 60));
  if (mentionNames.length > MAX_MENTION_NAMES) throw new OpError("invalid-argument", `At most ${MAX_MENTION_NAMES} mention names.`);

  const members = await loadMembers(actor.houseId);
  const target = members.find((m) => m.uid === input.uid);
  if (!target) throw new OpError("not-found", "That person isn't in the house.");

  // Every name must point to one person only, or "ok @name" would be ambiguous.
  const mine = new Set([nickname, ...mentionNames].map(normalizeName));
  for (const other of members) {
    if (other.uid === target.uid) continue;
    const clash = [other.nickname, ...other.mentionNames].map(normalizeName).find((n) => mine.has(n));
    if (clash) throw new OpError("already-exists", `"${clash}" already belongs to ${other.nickname}.`);
  }

  await houseRef(actor.houseId).collection("members").doc(target.uid).update({ nickname, mentionNames });
}

export interface LinkZaloInput {
  uid: string;
  zaloUserId: string;
}

/** Link a Zalo account (from the "waiting to be linked" list) to a member. */
export async function linkZalo(actor: Actor, input: LinkZaloInput): Promise<void> {
  await assertManager(actor);
  const zaloUserId = requireText(input.zaloUserId, "Zalo account", 100);
  const house = houseRef(actor.houseId);

  await db().runTransaction(async (tx) => {
    const all = await tx.get(house.collection("members"));
    const target = all.docs.find((d) => d.id === String(input.uid));
    if (!target) throw new OpError("not-found", "That person isn't in the house.");
    const taken = all.docs.find((d) => d.get("zaloUserId") === zaloUserId);
    if (taken && taken.id !== target.id) {
      throw new OpError("already-exists", `That Zalo account is already linked to ${taken.get("nickname")}.`);
    }
    // The Manager's link also adds their Zalo name for "ok @Name", unless that
    // name already belongs to someone else (the Manager can edit it later).
    const unknown = await tx.get(house.collection("zaloUnknown").doc(zaloUserId));
    const zaloName = unknown.exists ? (unknown.get("displayName") as string) : null;
    const mine = target.get("mentionNames") as string[];
    const used = new Set(all.docs.filter((d) => d.id !== target.id)
      .flatMap((d) => [d.get("nickname") as string, ...(d.get("mentionNames") as string[])]).map(normalizeName));
    const addName = zaloName && !used.has(normalizeName(zaloName)) &&
      !mine.map(normalizeName).includes(normalizeName(zaloName)) && mine.length < MAX_MENTION_NAMES;
    tx.update(target.ref, { zaloUserId, ...(addName ? { mentionNames: [...mine, zaloName] } : {}) });
    tx.delete(unknown.ref);
  });
}

export async function unlinkZalo(actor: Actor, input: { uid: string }): Promise<void> {
  await assertManager(actor);
  const ref = houseRef(actor.houseId).collection("members").doc(String(input.uid));
  if (!(await ref.get()).exists) throw new OpError("not-found", "That person isn't in the house.");
  await ref.update({ zaloUserId: null });
}

/** Link the house to its Zalo group (one group ↔ one house). */
export async function linkZaloGroup(actor: Actor, input: { zaloGroupId: string }): Promise<void> {
  await assertManager(actor);
  const groupId = requireText(input.zaloGroupId, "Zalo group id", 100);
  const groupRef = db().doc(`zaloGroups/${groupId}`);
  const house = houseRef(actor.houseId);

  await db().runTransaction(async (tx) => {
    const group = await tx.get(groupRef);
    if (group.exists && group.get("houseId") !== actor.houseId) {
      throw new OpError("already-exists", "That Zalo group belongs to another house.");
    }
    const old = (await tx.get(house)).get("zaloGroupId") as string | null;
    if (old && old !== groupId) tx.delete(db().doc(`zaloGroups/${old}`));
    tx.set(groupRef, { houseId: actor.houseId });
    tx.update(house, { zaloGroupId: groupId });
  });
}

/** Webhook: remember a sender nobody has linked yet, for the Manager's list. */
export async function rememberUnknownSender(houseId: string, zaloUserId: string, displayName: string): Promise<void> {
  await houseRef(houseId).collection("zaloUnknown").doc(zaloUserId).set({ displayName, lastSeenAt: FieldValue.serverTimestamp() });
}
