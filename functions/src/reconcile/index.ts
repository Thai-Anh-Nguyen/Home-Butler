/**
 * Pure bill-edit reconciliation (architecture §3.3, "Editing and deleting"). No I/O.
 *
 * Given the shares a bill has now and the shares a re-run of the splitter
 * produces, decide what happens to each member's share. A member who already
 * said they paid (pending) or was accepted (paid) and whose amount changes is a
 * **conflict**: the edit is saved only after the payee confirms they settled
 * the difference outside the app. Deleting a bill is reconciling to no shares.
 *
 * The payee's own share is always paid and never conflicts.
 */

export type ShareStatus = "unpaid" | "pending" | "paid";

export interface CurrentShare {
  memberId: string;
  amount: number;
  status: ShareStatus;
}

export interface NewShare {
  memberId: string;
  amount: number;
}

export type ChangeKind =
  | "unchanged" // same amount: status kept
  | "updated" // unpaid, new amount: still unpaid
  | "added" // new to the bill
  | "removed" // was unpaid (or the payee), no longer in the bill
  | "reset" // CONFLICT: was pending/paid, amount changed → unpaid at the new amount
  | "resetRemoved"; // CONFLICT: was pending/paid, no longer in the bill → removed (needs a refund)

export interface Change {
  memberId: string;
  kind: ChangeKind;
  conflict: boolean;
  oldAmount: number | null;
  newAmount: number | null;
  oldStatus: ShareStatus | null;
  /** Status after the edit; null when the share is removed. */
  newStatus: ShareStatus | null;
}

export interface Reconciliation {
  /** One entry per member in either list: new-share order first, then removed members in old order. */
  changes: Change[];
  /** The changes that need the payee's confirmation. */
  conflicts: Change[];
}

export function reconcileShares(current: CurrentShare[], next: NewShare[], payeeId: string): Reconciliation {
  const before = new Map(current.map((s) => [s.memberId, s]));
  const after = new Set(next.map((s) => s.memberId));
  const changes: Change[] = [];

  for (const n of next) {
    const old = before.get(n.memberId);
    const isPayee = n.memberId === payeeId;
    const base = { memberId: n.memberId, newAmount: n.amount };

    if (!old) {
      changes.push({ ...base, kind: "added", conflict: false, oldAmount: null, oldStatus: null, newStatus: isPayee ? "paid" : "unpaid" });
    } else if (old.amount === n.amount) {
      changes.push({ ...base, kind: "unchanged", conflict: false, oldAmount: old.amount, oldStatus: old.status, newStatus: old.status });
    } else if (isPayee) {
      // The payee doesn't pay themselves: a new amount is never a conflict.
      changes.push({ ...base, kind: "updated", conflict: false, oldAmount: old.amount, oldStatus: old.status, newStatus: "paid" });
    } else if (old.status === "unpaid") {
      changes.push({ ...base, kind: "updated", conflict: false, oldAmount: old.amount, oldStatus: "unpaid", newStatus: "unpaid" });
    } else {
      changes.push({ ...base, kind: "reset", conflict: true, oldAmount: old.amount, oldStatus: old.status, newStatus: "unpaid" });
    }
  }

  for (const old of current) {
    if (after.has(old.memberId)) continue;
    const conflict = old.memberId !== payeeId && old.status !== "unpaid";
    changes.push({
      memberId: old.memberId,
      kind: conflict ? "resetRemoved" : "removed",
      conflict,
      oldAmount: old.amount,
      newAmount: null,
      oldStatus: old.status,
      newStatus: null,
    });
  }

  return { changes, conflicts: changes.filter((c) => c.conflict) };
}

/** True when every share after the edit is paid (the bill is settled). */
export function allPaid(changes: Change[]): boolean {
  const remaining = changes.filter((c) => c.newStatus !== null);
  return remaining.length > 0 && remaining.every((c) => c.newStatus === "paid");
}
