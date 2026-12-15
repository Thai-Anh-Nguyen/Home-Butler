/**
 * Shared plumbing for domain operations (architecture §5).
 *
 * An operation is a plain async function `(actor, input, now?) => result`.
 * It checks permissions and business rules itself, so the app's callables and
 * the Zalo bot enforce the same rules by calling the same function.
 * Errors are `OpError`s with a message fit to show a person; callables turn
 * them into HttpsErrors and the bot turns them into a reply.
 */
import { DocumentReference, Firestore, Timestamp, getFirestore } from "firebase-admin/firestore";
import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import { logger } from "firebase-functions/v2";
import { HouseDoc, MemberDoc } from "./model";
import { requireHouse } from "./access";
import { SEND_SECRETS } from "./secrets";

export type OpErrorCode =
  | "invalid-argument"
  | "not-found"
  | "permission-denied"
  | "failed-precondition"
  | "already-exists";

export class OpError extends Error {
  constructor(
    public readonly code: OpErrorCode,
    message: string,
    /** Extra detail for the caller, e.g. the bill numbers to choose from. */
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Who is acting, in which house. */
export interface Actor {
  uid: string;
  houseId: string;
}

export const db = (): Firestore => getFirestore();
export const houseRef = (houseId: string): DocumentReference => db().doc(`houses/${houseId}`);
export const ts = (d: Date): Timestamp => Timestamp.fromDate(d);
export const toDate = (t: unknown): Date | null => (t instanceof Timestamp ? t.toDate() : null);

export interface Member extends MemberDoc {
  uid: string;
}

export async function loadHouse(houseId: string): Promise<HouseDoc> {
  const snap = await houseRef(houseId).get();
  if (!snap.exists) throw new OpError("not-found", "That house doesn't exist.");
  return snap.data() as HouseDoc;
}

/** Members in join order (the order used for splits and new queues). */
export async function loadMembers(houseId: string): Promise<Member[]> {
  const snap = await houseRef(houseId).collection("members").orderBy("joinedAt").get();
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as MemberDoc) }));
}

export async function assertManager(actor: Actor): Promise<HouseDoc> {
  const house = await loadHouse(actor.houseId);
  if (house.managerId !== actor.uid) throw new OpError("permission-denied", "Only the Manager can do this.");
  return house;
}

/** A trimmed, non-empty string of at most `max` characters. */
export function requireText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || value.trim() === "") throw new OpError("invalid-argument", `${field} is required.`);
  const text = value.trim();
  if (text.length > max) throw new OpError("invalid-argument", `${field} is too long (max ${max}).`);
  return text;
}

export function optionalText(value: unknown, field: string, max: number): string | null {
  return value === undefined || value === null || value === "" ? null : requireText(value, field, max);
}

/** A Storage path the client uploaded, inside this house's `folder`. */
export function optionalPath(value: unknown, houseId: string, folder: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const prefix = `houses/${houseId}/${folder}/`;
  if (typeof value !== "string" || !value.startsWith(prefix) || value.includes("..")) {
    throw new OpError("invalid-argument", "That photo isn't in the right place.");
  }
  return value;
}

/** Wrap an operation as a callable for the app: signed-in house member, OpError → HttpsError. */
export function callable<I, O>(op: (actor: Actor, input: I) => Promise<O>) {
  return onCall({ secrets: SEND_SECRETS }, async (req: CallableRequest) => {
    const actor = await requireHouse(req);
    try {
      return await op(actor, (req.data ?? {}) as I);
    } catch (e) {
      if (e instanceof OpError) throw new HttpsError(e.code, e.message, e.details);
      logger.error("operation failed", e);
      throw new HttpsError("internal", "Something went wrong. Try again.");
    }
  });
}
