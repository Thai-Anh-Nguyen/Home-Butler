import { describe, expect, it } from "vitest";
import { CurrentShare, NewShare, ShareStatus, allPaid, reconcileShares } from "./index";

// Every row of the edit table in docs/architecture.md §3.3, plus the payee and delete cases.
const cur = (memberId: string, amount: number, status: ShareStatus): CurrentShare => ({ memberId, amount, status });
const next = (memberId: string, amount: number): NewShare => ({ memberId, amount });
const one = (current: CurrentShare[], n: NewShare[], memberId: string, payee = "mgr") =>
  reconcileShares(current, n, payee).changes.find((c) => c.memberId === memberId)!;

describe("reconcileShares: amount unchanged", () => {
  it.each(["unpaid", "pending", "paid"] as const)("keeps a %s share as it is", (status) => {
    expect(one([cur("a", 100, status)], [next("a", 100)], "a")).toMatchObject({
      kind: "unchanged", conflict: false, oldStatus: status, newStatus: status, oldAmount: 100, newAmount: 100,
    });
  });
});

describe("reconcileShares: amount changed", () => {
  it("an unpaid share takes the new amount and stays unpaid", () => {
    expect(one([cur("a", 100, "unpaid")], [next("a", 120)], "a")).toMatchObject({
      kind: "updated", conflict: false, oldAmount: 100, newAmount: 120, newStatus: "unpaid",
    });
  });

  it.each(["pending", "paid"] as const)("a %s share is a conflict and resets to unpaid", (status) => {
    expect(one([cur("a", 2_797_000, status)], [next("a", 2_810_000)], "a")).toMatchObject({
      kind: "reset", conflict: true, oldAmount: 2_797_000, newAmount: 2_810_000, oldStatus: status, newStatus: "unpaid",
    });
  });

  it("a decrease is a conflict too (the payee owes a refund)", () => {
    expect(one([cur("a", 100, "paid")], [next("a", 90)], "a")).toMatchObject({ kind: "reset", conflict: true });
  });
});

describe("reconcileShares: members joining or leaving the bill", () => {
  it("a member new to the bill is added unpaid", () => {
    expect(one([], [next("a", 50)], "a")).toMatchObject({
      kind: "added", conflict: false, oldAmount: null, oldStatus: null, newAmount: 50, newStatus: "unpaid",
    });
  });

  it("an unpaid member no longer in the bill is removed", () => {
    expect(one([cur("a", 50, "unpaid")], [], "a")).toMatchObject({
      kind: "removed", conflict: false, oldAmount: 50, newAmount: null, newStatus: null,
    });
  });

  it.each(["pending", "paid"] as const)("a %s member no longer in the bill is a conflict (refund)", (status) => {
    expect(one([cur("a", 50, status)], [], "a")).toMatchObject({
      kind: "resetRemoved", conflict: true, oldStatus: status, newStatus: null,
    });
  });
});

describe("reconcileShares: the payee", () => {
  it("a payee added to the bill starts paid", () => {
    expect(one([], [next("mgr", 10)], "mgr")).toMatchObject({ kind: "added", newStatus: "paid", conflict: false });
  });

  it("a payee whose amount changes stays paid, no conflict", () => {
    expect(one([cur("mgr", 10, "paid")], [next("mgr", 99)], "mgr")).toMatchObject({
      kind: "updated", newStatus: "paid", conflict: false,
    });
  });

  it("a payee removed from the bill is not a conflict", () => {
    expect(one([cur("mgr", 10, "paid")], [], "mgr")).toMatchObject({ kind: "removed", conflict: false });
  });
});

describe("reconcileShares: whole bills", () => {
  const before = [cur("mgr", 2_830_000, "paid"), cur("a", 2_830_000, "paid"), cur("b", 2_830_000, "pending"), cur("c", 2_797_000, "unpaid")];

  it("lists only the conflicts for the pop-up", () => {
    // Water was off by 40,000: everyone +10,000.
    const r = reconcileShares(before, [next("mgr", 2_840_000), next("a", 2_840_000), next("b", 2_840_000), next("c", 2_807_000)], "mgr");
    expect(r.conflicts.map((c) => c.memberId)).toEqual(["a", "b"]);
    expect(r.changes.map((c) => c.kind)).toEqual(["updated", "reset", "reset", "updated"]);
  });

  it("an edit that changes nobody's amount has no conflicts", () => {
    const r = reconcileShares(before, before.map((s) => next(s.memberId, s.amount)), "mgr");
    expect(r.conflicts).toEqual([]);
    expect(r.changes.every((c) => c.kind === "unchanged")).toBe(true);
  });

  it("deleting a bill only the payee has paid has no conflicts", () => {
    const r = reconcileShares([cur("mgr", 10, "paid"), cur("a", 10, "unpaid")], [], "mgr");
    expect(r.conflicts).toEqual([]);
    expect(r.changes.map((c) => c.kind)).toEqual(["removed", "removed"]);
  });

  it("deleting a bill someone has paid lists them as conflicts", () => {
    const r = reconcileShares(before, [], "mgr");
    expect(r.conflicts.map((c) => [c.memberId, c.kind])).toEqual([["a", "resetRemoved"], ["b", "resetRemoved"]]);
  });

  it("orders changes: new shares first, then removed members", () => {
    const r = reconcileShares([cur("x", 1, "unpaid"), cur("a", 1, "unpaid")], [next("b", 1), next("a", 1)], "mgr");
    expect(r.changes.map((c) => c.memberId)).toEqual(["b", "a", "x"]);
  });

  it("does not mutate its input", () => {
    const copy = structuredClone(before);
    reconcileShares(before, [next("a", 1)], "mgr");
    expect(before).toEqual(copy);
  });
});

describe("allPaid", () => {
  it("is true only when every remaining share is paid", () => {
    const paid = reconcileShares([cur("mgr", 10, "paid"), cur("a", 10, "paid")], [next("mgr", 10), next("a", 10)], "mgr");
    expect(allPaid(paid.changes)).toBe(true);
    const reset = reconcileShares([cur("mgr", 10, "paid"), cur("a", 10, "paid")], [next("mgr", 10), next("a", 12)], "mgr");
    expect(allPaid(reset.changes)).toBe(false);
  });

  it("is false for a deleted bill (nothing remains)", () => {
    expect(allPaid(reconcileShares([cur("a", 1, "paid")], [], "mgr").changes)).toBe(false);
  });
});
