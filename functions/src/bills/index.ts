/**
 * confirmBill (callable) and onShareUpdated (trigger). Architecture §4, ADR 0004/0005.
 * The app never moves money: shares are only marked Paid (housemate) and Accepted (Manager).
 */
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { onDocumentUpdated } from "firebase-functions/v2/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { requireManager } from "../access";
import { notify } from "../notify";
import { BillItem, SplitError, splitBill, sumItems } from "../splitter";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function parseItems(raw: unknown): BillItem[] {
  if (!Array.isArray(raw)) throw new HttpsError("invalid-argument", "Items must be a list.");
  return raw.map((r) => {
    const split = r?.split?.type === "perPerson"
      ? { type: "perPerson" as const, memberId: String(r.split.memberId ?? "") }
      : { type: r?.split?.type } as BillItem["split"];
    return { label: String(r?.label ?? ""), amount: Number(r?.amount), split };
  });
}

/**
 * Manager confirms a bill: checks the items add up to the total, splits it,
 * and saves the Bill and one Share per member. The Manager's own share is
 * created already paid (they are the one being paid).
 */
export const confirmBill = onCall(async (req) => {
  const { uid: managerId, houseId } = await requireManager(req);
  const month = String(req.data?.month ?? "");
  if (!MONTH.test(month)) throw new HttpsError("invalid-argument", "Pick the month the bill is for.");
  const items = parseItems(req.data?.items);
  const total = Number(req.data?.total);

  const db = getFirestore();
  const house = db.doc(`houses/${houseId}`);
  const memberIds = (await house.collection("members").orderBy("joinedAt").get()).docs.map((d) => d.id);

  let shares;
  try {
    shares = splitBill(items, memberIds, managerId);
  } catch (e) {
    if (e instanceof SplitError) throw new HttpsError("invalid-argument", e.message);
    throw e;
  }
  // Invariant 1: items sum to the bill total.
  if (total !== sumItems(items)) {
    throw new HttpsError("invalid-argument", `The items add up to ${sumItems(items)} đ but the bill total is ${total} đ.`);
  }

  const bill = house.collection("bills").doc();
  const batch = db.batch();
  const allPaid = shares.every((s) => s.memberId === managerId);
  batch.set(bill, {
    month,
    items: items.map((i) => ({ ...i, label: i.label.trim() })),
    total,
    status: allPaid ? "settled" : "open",
    createdBy: managerId,
    createdAt: FieldValue.serverTimestamp(),
  });
  for (const s of shares) {
    const mine = s.memberId === managerId;
    batch.set(house.collection("shares").doc(`${bill.id}_${s.memberId}`), {
      billId: bill.id,
      month,
      memberId: s.memberId,
      amount: s.amount,
      lines: s.lines,
      status: mine ? "paid" : "unpaid",
      ...(mine ? { acceptedAt: FieldValue.serverTimestamp() } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();

  await notify({ houseId, to: shares.map((s) => s.memberId).filter((m) => m !== managerId), group: true, text: `Bills for ${month} are ready` });
  return { billId: bill.id, shares: shares.length };
});

/** Share status changes: tell the Manager about a payment; settle the bill when all are paid. */
export const onShareUpdated = onDocumentUpdated("houses/{houseId}/shares/{shareId}", async (event) => {
  const before = event.data?.before.data();
  const after = event.data?.after.data();
  if (!before || !after || before.status === after.status) return;
  const { houseId } = event.params;
  const db = getFirestore();
  const house = db.doc(`houses/${houseId}`);

  if (after.status === "pending") {
    const [member, h] = await Promise.all([house.collection("members").doc(after.memberId).get(), house.get()]);
    await notify({ houseId, to: [h.get("managerId")], text: `${member.get("displayName")} says they paid ${after.amount} đ for ${after.month}` });
    return;
  }

  if (after.status === "paid") {
    const settled = await db.runTransaction(async (tx) => {
      const bill = house.collection("bills").doc(after.billId);
      const [b, shares] = await Promise.all([tx.get(bill), tx.get(house.collection("shares").where("billId", "==", after.billId))]);
      if (b.get("status") === "settled" || shares.docs.some((s) => s.get("status") !== "paid")) return false;
      tx.update(bill, { status: "settled", settledAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (settled) await notify({ houseId, to: [], group: true, text: `${after.month} bills are settled` });
  }
});
