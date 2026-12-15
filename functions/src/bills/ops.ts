/**
 * Bill and payment operations (architecture §3.3, §5). Called by callables and the bot.
 *
 * - saveBill creates a bill, or edits one through `reconcileShares`: with
 *   conflicts and no confirmation it returns them and writes nothing.
 * - The payee is the Manager for now (the field is ready for housemate expenses).
 * - The payee's own share is always paid; the bill settles when all are.
 */
import { DocumentReference, Transaction } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { logger } from "firebase-functions/v2";
import { Actor, OpError, assertManager, db, houseRef, loadMembers, optionalPath, requireText, toDate, ts } from "../ops";
import { BillDoc, BillItem, HouseDoc, ShareDoc } from "../model";
import { SplitError, splitBill, sumItems } from "../splitter";
import { Change, reconcileShares } from "../reconcile";
import { defaultDeadline } from "../schedule";
import { notify } from "../notify";
import { formatVnd } from "./format";

const bills = (houseId: string) => houseRef(houseId).collection("bills");
const shares = (houseId: string) => houseRef(houseId).collection("shares");
const shareId = (billId: string, uid: string) => `${billId}_${uid}`;

const MAX_ITEMS = 30;
const MAX_PHOTOS = 5;

export interface SaveBillInput {
  billId?: string;
  title: string;
  items: BillItem[];
  /** ISO instant, "default" (house setting), or null for no deadline. */
  deadline: string | null;
  photoPaths?: string[];
  /** Save even though some people who already paid get a new amount. */
  confirmConflicts?: boolean;
}

export interface ConflictView {
  memberId: string;
  kind: Change["kind"];
  oldAmount: number | null;
  newAmount: number | null;
  oldStatus: Change["oldStatus"];
}

export type SaveBillResult =
  | { saved: true; billId: string; no: number }
  | { saved: false; conflicts: ConflictView[] };

function parseDeadline(value: unknown, house: HouseDoc, now: Date): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value === "default") {
    return defaultDeadline(now, house.settings.billDeadlineDay, house.settings.billDeadlineTime);
  }
  const d = typeof value === "string" ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) throw new OpError("invalid-argument", "That deadline isn't a valid date.");
  return d;
}

function cleanItems(items: unknown): BillItem[] {
  if (!Array.isArray(items)) throw new OpError("invalid-argument", "Add at least one item.");
  if (items.length > MAX_ITEMS) throw new OpError("invalid-argument", `At most ${MAX_ITEMS} items.`);
  return items.map((i) => ({
    label: typeof i?.label === "string" ? i.label.trim() : "",
    amount: i?.amount,
    memberIds: Array.isArray(i?.memberIds) ? i.memberIds.map(String) : [],
  }));
}

const view = (c: Change): ConflictView => ({
  memberId: c.memberId, kind: c.kind, oldAmount: c.oldAmount, newAmount: c.newAmount, oldStatus: c.oldStatus,
});

/** Apply reconciled changes to the share docs (inside a transaction). */
function writeShares(
  tx: Transaction,
  houseId: string,
  billRef: DocumentReference,
  no: number,
  changes: Change[],
  linesFor: Map<string, { amount: number; lines: { label: string; amount: number }[] }>,
  payeeId: string,
  now: Date,
) {
  for (const c of changes) {
    const ref = shares(houseId).doc(shareId(billRef.id, c.memberId));
    const split = linesFor.get(c.memberId);
    switch (c.kind) {
      case "added": {
        const doc: ShareDoc = {
          billId: billRef.id, no, memberId: c.memberId, amount: split!.amount, lines: split!.lines,
          status: c.newStatus!, late: false, receiptPath: null,
          paidAt: c.memberId === payeeId ? ts(now) : null,
          acceptedAt: c.memberId === payeeId ? ts(now) : null,
          acceptedBy: c.memberId === payeeId ? payeeId : null,
        };
        tx.set(ref, doc);
        break;
      }
      case "unchanged":
        tx.update(ref, { lines: split!.lines, no });
        break;
      case "updated":
        tx.update(ref, { amount: split!.amount, lines: split!.lines, status: c.newStatus, no });
        break;
      case "reset":
        tx.update(ref, {
          amount: split!.amount, lines: split!.lines, status: "unpaid", no,
          paidAt: null, acceptedAt: null, acceptedBy: null, receiptPath: null,
        });
        break;
      case "removed":
      case "resetRemoved":
        tx.delete(ref);
        break;
    }
  }
}

export async function saveBill(actor: Actor, input: SaveBillInput, now = new Date()): Promise<SaveBillResult> {
  const house = await assertManager(actor);
  const h = actor.houseId;
  const payeeId = actor.uid;
  const title = requireText(input.title, "Bill title", 60);
  const items = cleanItems(input.items);
  const photoPaths = (input.photoPaths ?? []).map((p) => optionalPath(p, h, "bills")!).filter(Boolean);
  if (photoPaths.length > MAX_PHOTOS) throw new OpError("invalid-argument", `At most ${MAX_PHOTOS} photos.`);
  const deadline = parseDeadline(input.deadline, house, now);

  const members = await loadMembers(h);
  const memberIds = members.map((m) => m.uid);
  const nick = new Map(members.map((m) => [m.uid, m.nickname]));
  let split;
  try {
    split = splitBill(items, memberIds, payeeId);
  } catch (e) {
    if (e instanceof SplitError) throw new OpError("invalid-argument", e.message);
    throw e;
  }
  const linesFor = new Map(split.map((s) => [s.memberId, { amount: s.amount, lines: s.lines }]));
  const total = sumItems(items);

  let event: { kind: "posted" | "updated" | "settled"; resets: Change[] } = { kind: "posted", resets: [] };
  const result = await db().runTransaction(async (tx): Promise<SaveBillResult> => {
    if (!input.billId) {
      // New bill: next number, every share unpaid except the payee's.
      const houseSnap = await tx.get(houseRef(h));
      const no = (houseSnap.get("nextBillNo") as number) ?? 1;
      const ref = bills(h).doc();
      const { changes } = reconcileShares([], split, payeeId);
      const settled = changes.every((c) => c.newStatus === "paid");
      const doc: BillDoc = {
        no, title, payeeId, items, total, deadline: deadline ? ts(deadline) : null, photoPaths,
        status: settled ? "settled" : "open",
        history: [{ at: ts(now), text: `Posted by ${nick.get(actor.uid) ?? "the payee"}` }],
        remindedAt: null, lateProcessedAt: null, createdBy: actor.uid, createdAt: ts(now),
        settledAt: settled ? ts(now) : null,
      };
      tx.set(ref, doc);
      tx.update(houseRef(h), { nextBillNo: no + 1 });
      writeShares(tx, h, ref, no, changes, linesFor, payeeId, now);
      return { saved: true, billId: ref.id, no };
    }

    // Edit.
    const ref = bills(h).doc(String(input.billId));
    const billSnap = await tx.get(ref);
    if (!billSnap.exists) throw new OpError("not-found", "That bill doesn't exist.");
    const bill = billSnap.data() as BillDoc;
    if (bill.payeeId !== actor.uid) throw new OpError("permission-denied", "Only the bill's payee can edit it.");
    const current = (await tx.get(shares(h).where("billId", "==", ref.id))).docs.map((d) => d.data() as ShareDoc);
    const { changes, conflicts } = reconcileShares(current, split, payeeId);
    if (conflicts.length > 0 && !input.confirmConflicts) return { saved: false, conflicts: conflicts.map(view) };

    const settled = changes.filter((c) => c.newStatus !== null).every((c) => c.newStatus === "paid");
    const history = [...bill.history];
    for (const c of conflicts) {
      history.push({
        at: ts(now),
        text: `${nick.get(c.memberId) ?? "A former member"}: reset after edit, was ${c.oldStatus} ${formatVnd(c.oldAmount!)}` +
          (c.newAmount === null ? ", removed from the bill" : `, now ${formatVnd(c.newAmount)}`),
      });
    }
    history.push({ at: ts(now), text: "Edited" });
    const oldDeadline = toDate(bill.deadline);
    const deadlineChanged = (oldDeadline?.getTime() ?? null) !== (deadline?.getTime() ?? null);
    tx.update(ref, {
      title, items, total, photoPaths, history,
      deadline: deadline ? ts(deadline) : null,
      ...(deadlineChanged ? { remindedAt: null, lateProcessedAt: null } : {}),
      status: settled ? "settled" : "open",
      settledAt: settled ? (bill.settledAt ?? ts(now)) : null,
    });
    writeShares(tx, h, ref, bill.no, changes, linesFor, payeeId, now);
    event = { kind: settled && bill.status !== "settled" ? "settled" : "updated", resets: conflicts };
    return { saved: true, billId: ref.id, no: bill.no };
  });

  if (result.saved) {
    if (!input.billId) await notify(h, { type: "billPosted", billId: result.billId });
    else if (event.kind === "settled") await notify(h, { type: "billSettled", billId: result.billId });
    else {
      await notify(h, {
        type: "billUpdated",
        billId: result.billId,
        resets: event.resets.map((c) => ({ memberId: c.memberId, oldAmount: c.oldAmount, newAmount: c.newAmount })),
      });
    }
  }
  return result;
}

export type DeleteBillResult = { deleted: true } | { deleted: false; conflicts: ConflictView[] };

export async function deleteBill(actor: Actor, input: { billId: string; confirmConflicts?: boolean }): Promise<DeleteBillResult> {
  await assertManager(actor);
  const h = actor.houseId;
  const ref = bills(h).doc(String(input.billId));
  let removed: { no: number; title: string; photoPaths: string[]; resets: Change[] } | null = null;

  const result = await db().runTransaction(async (tx): Promise<DeleteBillResult> => {
    const billSnap = await tx.get(ref);
    if (!billSnap.exists) throw new OpError("not-found", "That bill doesn't exist.");
    const bill = billSnap.data() as BillDoc;
    if (bill.payeeId !== actor.uid) throw new OpError("permission-denied", "Only the bill's payee can delete it.");
    const current = await tx.get(shares(h).where("billId", "==", ref.id));
    const { conflicts } = reconcileShares(current.docs.map((d) => d.data() as ShareDoc), [], bill.payeeId);
    if (conflicts.length > 0 && !input.confirmConflicts) return { deleted: false, conflicts: conflicts.map(view) };
    current.docs.forEach((d) => tx.delete(d.ref));
    tx.delete(ref);
    removed = { no: bill.no, title: bill.title, photoPaths: bill.photoPaths, resets: conflicts };
    return { deleted: true };
  });

  if (removed) {
    const r: { no: number; title: string; photoPaths: string[]; resets: Change[] } = removed;
    await Promise.all(r.photoPaths.map((p) => getStorage().bucket().file(p).delete().catch((e) => logger.warn("photo delete", e))));
    await notify(h, { type: "billDeleted", no: r.no, title: r.title, resets: r.resets.map((c) => ({ memberId: c.memberId, oldAmount: c.oldAmount })) });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Payments

/**
 * The open bill a command means. With a number, that bill. Without one, the
 * only open bill matching `filter`; two or more → an "ambiguous" error with
 * their numbers so the bot can ask "Which one? paid 7 or paid 8".
 */
async function pickOpenBill(
  houseId: string,
  no: number | undefined,
  filter: (billId: string, bill: BillDoc) => Promise<boolean>,
): Promise<{ id: string; bill: BillDoc }> {
  if (no !== undefined && no !== null) {
    const snap = await bills(houseId).where("no", "==", Number(no)).limit(1).get();
    if (snap.empty) throw new OpError("not-found", `There's no bill ${no}.`);
    return { id: snap.docs[0].id, bill: snap.docs[0].data() as BillDoc };
  }
  const open = await bills(houseId).where("status", "==", "open").get();
  const matching = [];
  for (const d of open.docs) if (await filter(d.id, d.data() as BillDoc)) matching.push({ id: d.id, bill: d.data() as BillDoc });
  if (matching.length === 0) throw new OpError("not-found", "There's no open bill for that.");
  if (matching.length > 1) {
    const nos = matching.map((m) => m.bill.no).sort((a, b) => a - b);
    throw new OpError("failed-precondition", `More than one bill is open: ${nos.join(", ")}. Say which one.`, { ambiguous: nos });
  }
  return matching[0];
}

export interface MarkPaidInput {
  billNo?: number;
  receiptPath?: string | null;
}

/** A member says they paid: unpaid → pending. */
export async function markPaid(actor: Actor, input: MarkPaidInput, now = new Date()): Promise<{ billId: string; no: number; amount: number }> {
  const h = actor.houseId;
  const statusOn = async (id: string) => (await shares(h).doc(shareId(id, actor.uid)).get()).get("status") as string | undefined;
  let picked;
  try {
    picked = await pickOpenBill(h, input.billNo, async (id) => (await statusOn(id)) === "unpaid");
  } catch (e) {
    // Nothing unpaid: say why, if they already claimed a bill that's still open.
    if (e instanceof OpError && e.code === "not-found" && input.billNo === undefined) {
      await pickOpenBill(h, undefined, async (id) => (await statusOn(id)) === "pending").then(
        () => { throw new OpError("failed-precondition", "You already said you paid. Waiting for the payee."); },
        () => { throw new OpError("not-found", "You have nothing left to pay."); },
      );
    }
    throw e;
  }
  const { id: billId, bill } = picked;
  const ref = shares(h).doc(shareId(billId, actor.uid));
  // The app uploads here; the bot stores receipts it receives in the same folder.
  const receiptPath = optionalPath(input.receiptPath, h, `receipts/${ref.id}`);

  const amount = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new OpError("not-found", `You have nothing to pay on bill ${bill.no}.`);
    const share = snap.data() as ShareDoc;
    if (share.status === "pending") throw new OpError("failed-precondition", "You already said you paid. Waiting for the payee.");
    if (share.status === "paid") throw new OpError("failed-precondition", "You're already marked paid.");
    tx.update(ref, { status: "pending", paidAt: ts(now), ...(receiptPath ? { receiptPath } : {}) });
    return share.amount;
  });
  await notify(h, { type: "paidClaimed", billId, memberId: actor.uid });
  return { billId, no: bill.no, amount };
}

export interface AcceptPaymentInput {
  billNo?: number;
  /** One member, or "all" for everyone not yet paid. */
  memberId: string | "all";
}

/** The payee accepts: unpaid|pending → paid. Settles the bill when everyone is paid. */
export async function acceptPayment(
  actor: Actor,
  input: AcceptPaymentInput,
  now = new Date(),
): Promise<{ billId: string; no: number; acceptedIds: string[]; settled: boolean }> {
  const h = actor.houseId;
  const { id: billId, bill } = await pickOpenBill(h, input.billNo, async (_id, b) => b.payeeId === actor.uid);
  if (bill.payeeId !== actor.uid) throw new OpError("permission-denied", "Only the bill's payee can accept payments.");
  if (bill.status !== "open") throw new OpError("failed-precondition", `Bill ${bill.no} is already settled.`);

  const out = await db().runTransaction(async (tx) => {
    const all = (await tx.get(shares(h).where("billId", "==", billId))).docs;
    const notPaid = all.filter((d) => d.get("status") !== "paid");
    let targets;
    if (input.memberId === "all") {
      targets = notPaid;
    } else {
      const share = all.find((d) => d.get("memberId") === input.memberId);
      if (!share) throw new OpError("not-found", `They have nothing to pay on bill ${bill.no}.`);
      if (share.get("status") === "paid") throw new OpError("failed-precondition", `They're already marked paid on bill ${bill.no}.`);
      targets = [share];
    }
    if (targets.length === 0) throw new OpError("failed-precondition", "Everyone has already paid.");
    for (const d of targets) tx.update(d.ref, { status: "paid", acceptedAt: ts(now), acceptedBy: actor.uid });
    const settled = notPaid.length === targets.length;
    if (settled) tx.update(bills(h).doc(billId), { status: "settled", settledAt: ts(now) });
    return { acceptedIds: targets.map((d) => d.get("memberId") as string), settled };
  });
  if (out.settled) await notify(h, { type: "billSettled", billId });
  return { billId, no: bill.no, ...out };
}

/** Who still owes on the open bill(s): for "bill" and the app's summary. */
export async function billStatus(actor: Actor, input: { billNo?: number }) {
  const h = actor.houseId;
  const { id: billId, bill } = await pickOpenBill(h, input.billNo, async () => true);
  const all = (await shares(h).where("billId", "==", billId).get()).docs.map((d) => d.data() as ShareDoc);
  return {
    billId, no: bill.no, title: bill.title, deadline: toDate(bill.deadline)?.toISOString() ?? null,
    unpaid: all.filter((s) => s.status === "unpaid").map((s) => ({ memberId: s.memberId, amount: s.amount, late: s.late })),
    pending: all.filter((s) => s.status === "pending").map((s) => ({ memberId: s.memberId, amount: s.amount })),
  };
}

/** Attach a receipt to a share after its member said `paid` in the bot (the app wraps this in M4). */
export async function attachReceipt(houseId: string, billId: string, uid: string, path: string): Promise<void> {
  if (!path.startsWith(`houses/${houseId}/receipts/${shareId(billId, uid)}/`)) throw new OpError("invalid-argument", "Wrong receipt path.");
  await shares(houseId).doc(shareId(billId, uid)).update({ receiptPath: path });
}
