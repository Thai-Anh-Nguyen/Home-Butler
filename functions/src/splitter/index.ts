/**
 * Pure bill splitter (architecture §3.3, ADR 0004). No I/O.
 *
 * - Money is integer VND.
 * - Each item is divided equally among the members ticked for it.
 * - The leftover đồng of an item go to the payee if the payee is ticked,
 *   otherwise to the first ticked member in house order.
 * - Shares always add up exactly to the sum of the items.
 */

export interface BillItem {
  label: string;
  amount: number;
  /** Members who share this item. */
  memberIds: string[];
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

/** Throws SplitError with a message fit to show the Manager. */
export function validateItems(items: BillItem[], houseMemberIds: string[], payeeId: string): void {
  if (houseMemberIds.length === 0) throw new SplitError("The house has no members.");
  if (!houseMemberIds.includes(payeeId)) throw new SplitError("The payee must be a member of the house.");
  if (items.length === 0) throw new SplitError("Add at least one item.");
  for (const item of items) {
    if (typeof item.label !== "string" || item.label.trim() === "") throw new SplitError("Every item needs a name.");
    const label = item.label.trim();
    if (!Number.isInteger(item.amount) || item.amount <= 0) {
      throw new SplitError(`"${label}" must be a whole, positive number of đồng.`);
    }
    if (item.amount > MAX_ITEM_VND) throw new SplitError(`"${label}" looks too large. Check the zeros.`);
    if (!Array.isArray(item.memberIds) || item.memberIds.length === 0) {
      throw new SplitError(`Tick at least one person for "${label}".`);
    }
    if (new Set(item.memberIds).size !== item.memberIds.length) {
      throw new SplitError(`"${label}" lists someone twice.`);
    }
    if (item.memberIds.some((id) => !houseMemberIds.includes(id))) {
      throw new SplitError(`"${label}" is ticked for someone not in the house.`);
    }
  }
}

export function sumItems(items: BillItem[]): number {
  return items.reduce((sum, i) => sum + i.amount, 0);
}

/**
 * One Share per member who owes something, in `houseMemberIds` order.
 * Members with nothing to pay are left out.
 */
export function splitBill(items: BillItem[], houseMemberIds: string[], payeeId: string): Share[] {
  validateItems(items, houseMemberIds, payeeId);
  const lines = new Map<string, ShareLine[]>(houseMemberIds.map((id) => [id, []]));

  for (const item of items) {
    const label = item.label.trim();
    // Ticked members in house order, so the result never depends on tick order.
    const ticked = houseMemberIds.filter((id) => item.memberIds.includes(id));
    const base = Math.floor(item.amount / ticked.length);
    const remainder = item.amount - base * ticked.length;
    const getsRemainder = ticked.includes(payeeId) ? payeeId : ticked[0];
    for (const id of ticked) {
      const amount = base + (id === getsRemainder ? remainder : 0);
      if (amount > 0) lines.get(id)!.push({ label, amount });
    }
  }

  const shares = houseMemberIds
    .map((memberId) => {
      const own = lines.get(memberId)!;
      return { memberId, amount: own.reduce((s, l) => s + l.amount, 0), lines: own };
    })
    .filter((s) => s.amount > 0);

  // Invariant 1: shares sum exactly to the items.
  const total = shares.reduce((s, x) => s + x.amount, 0);
  if (total !== sumItems(items)) throw new Error(`splitter bug: shares ${total} ≠ items ${sumItems(items)}`);
  return shares;
}
