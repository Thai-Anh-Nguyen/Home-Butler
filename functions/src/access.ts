import { getFirestore } from "firebase-admin/firestore";
import { CallableRequest, HttpsError } from "firebase-functions/v2/https";

/** The caller's house id, or an error if they are signed out or not in a house. */
export async function requireHouse(req: CallableRequest): Promise<{ uid: string; houseId: string }> {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const houseId = (await getFirestore().doc(`users/${req.auth.uid}`).get()).get("houseId") as string | undefined;
  if (!houseId) throw new HttpsError("failed-precondition", "You are not in a house.");
  return { uid: req.auth.uid, houseId };
}

/** Like requireHouse, but the caller must be that house's Manager. */
export async function requireManager(req: CallableRequest): Promise<{ uid: string; houseId: string }> {
  const who = await requireHouse(req);
  if ((await getFirestore().doc(`houses/${who.houseId}`).get()).get("managerId") !== who.uid) {
    throw new HttpsError("permission-denied", "Only the Manager can do this.");
  }
  return who;
}
