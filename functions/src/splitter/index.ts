/**
 * Pure bill splitter (architecture §5, ADR 0004). No I/O.
 *
 * - Money is integer VND.
 * - `equal` items are divided among all members; the leftover đồng that do not
 *   divide evenly go to the Manager.
 * - `perPerson` items go entirely to one member (e.g. motorbike parking).
 * - The shares always add up exactly to the sum of the items.
 */

export type Split = { type: "equal" } | { type: "perPerson"; memberId: string };

export interface BillItem {
  label: string;
  amount: number;
  split: Split;
}

export interface ShareLine {
  label: string;
  amount: number;
}

export interface Share {
  memberId: string;
  amount: number;
  lines: ShareLine[];
}

export class SplitError extends Error {}

/** Largest single amount accepted (1 billion đồng): catches typos with extra zeros. */
export const MAX_ITEM_VND = 1_000_000_000;

export function validateItems(items: BillItem[], memberIds: string[], managerId: string): void {
  if (memberIds.length === 0) throw new SplitError("The house has no members.");
  if (!memberIds.includes(managerId)) throw new SplitError("The Manager must be a member of the house.");
  if (items.length === 0) throw new SplitError("Add at least one item.");
  for (const item of items) {
    if (typeof item.label !== "string" || item.label.trim() === "") throw new SplitError("Every item needs a name.");
    if (!Number.isInteger(item.amount) || item.amount <= 0) {
      throw new SplitError(`"${item.label}" must be a whole, positive number of đồng.`);
    }
    if (item.amount > MAX_ITEM_VND) throw new SplitError(`"${item.label}" looks too large. Check the zeros.`);
    if (item.split?.type === "perPerson") {
      if (!memberIds.includes(item.split.memberId)) throw new SplitError(`"${item.label}" is assigned to someone not in the house.`);
    } else if (item.split?.type !== "equal") {
      throw new SplitError(`"${item.label}" needs a split: equal or one person.`);
    }
  }
}

export function sumItems(items: BillItem[]): number {
  return items.reduce((sum, i) => sum + i.amount, 0);
}

/**
 * One Share per member who owes something, in `memberIds` order.
 * Members whose total is 0 (only per-person items for others) are left out.
 */
export function splitBill(items: BillItem[], memberIds: string[], managerId: string): Share[] {
  validateItems(items, memberIds, managerId);
  const lines = new Map<string, ShareLine[]>(memberIds.map((id) => [id, []]));
  const add = (id: string, label: string, amount: number) => {
    if (amount > 0) lines.get(id)!.push({ label, amount });
  };

  for (const item of items) {
    const label = item.label.trim();
    if (item.split.type === "perPerson") {
      add(item.split.memberId, label, item.amount);
      continue;
    }
    const n = memberIds.length;
    const base = Math.floor(item.amount / n);
    const remainder = item.amount - base * n;
    for (const id of memberIds) add(id, label, base + (id === managerId ? remainder : 0));
  }

  const shares = memberIds
    .map((memberId) => {
      const own = lines.get(memberId)!;
      return { memberId, amount: own.reduce((s, l) => s + l.amount, 0), lines: own };
    })
    .filter((s) => s.amount > 0);

  // Invariant 2: shares sum exactly to the items.
  const total = shares.reduce((s, x) => s + x.amount, 0);
  if (total !== sumItems(items)) throw new Error(`splitter bug: shares ${total} ≠ items ${sumItems(items)}`);
  return shares;
}
