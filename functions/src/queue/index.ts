/**
 * Pure chore queue (architecture §3.2). No I/O.
 *
 * A chore's members stand in a queue; the front is whose turn it is.
 * The rule: **whoever did it goes to the back; everyone else keeps their place.**
 * If Phong covers for Nhat, Nhat stays at the front and Phong gets the credit.
 * Undo restores the queue saved before the done (`choreEvents.queueBefore`),
 * so it needs no function here.
 */

/** Whose turn it is, or null for an empty queue. */
export function currentTurn(queue: readonly string[]): string | null {
  return queue[0] ?? null;
}

/**
 * The queue after `doerId` did the chore. A doer who isn't in the queue
 * (not part of this chore) gets credit elsewhere but doesn't change the order.
 */
export function afterDone(queue: readonly string[], doerId: string): string[] {
  if (!queue.includes(doerId)) return [...queue];
  return [...queue.filter((id) => id !== doerId), doerId];
}

/**
 * Keep a queue consistent with the chore's member list (invariant 5):
 * existing members keep their order, removed members leave, new members join
 * at the back in the given order. Duplicates are dropped.
 */
export function syncQueue(queue: readonly string[], memberIds: readonly string[]): string[] {
  const wanted = new Set(memberIds);
  const kept = [...new Set(queue)].filter((id) => wanted.has(id));
  const added = [...new Set(memberIds)].filter((id) => !kept.includes(id));
  return [...kept, ...added];
}
