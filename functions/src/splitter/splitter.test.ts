import { describe, expect, it } from "vitest";
import { BillItem, SplitError, splitBill, sumItems } from "./index";

const house = ["mgr", "a", "b", "c"];
const equal = (label: string, amount: number): BillItem => ({ label, amount, split: { type: "equal" } });
const only = (label: string, amount: number, memberId: string): BillItem => ({ label, amount, split: { type: "perPerson", memberId } });
const amounts = (items: BillItem[], members = house) =>
  Object.fromEntries(splitBill(items, members, "mgr").map((s) => [s.memberId, s.amount]));

describe("splitBill", () => {
  it("splits an evenly divisible bill equally", () => {
    expect(amounts([equal("Rent", 8_000_000)])).toEqual({ mgr: 2_000_000, a: 2_000_000, b: 2_000_000, c: 2_000_000 });
  });

  it("gives the leftover đồng to the Manager", () => {
    // 100,003 / 4 = 25,000 r 3
    expect(amounts([equal("Water", 100_003)])).toEqual({ mgr: 25_003, a: 25_000, b: 25_000, c: 25_000 });
  });

  it("charges per-person items to that person only", () => {
    expect(amounts([equal("Wifi", 200_000), only("Parking", 120_000, "b")])).toEqual({
      mgr: 50_000, a: 50_000, b: 170_000, c: 50_000,
    });
  });

  it("keeps a line per item so each person sees what they pay for", () => {
    const b = splitBill([equal("Wifi", 200_000), only("Parking", 120_000, "b")], house, "mgr").find((s) => s.memberId === "b")!;
    expect(b.lines).toEqual([
      { label: "Wifi", amount: 50_000 },
      { label: "Parking", amount: 120_000 },
    ]);
  });

  it("shares always sum exactly to the items, across awkward amounts", () => {
    for (const n of [1, 2, 3, 4, 5, 7]) {
      const members = ["mgr", ...Array.from({ length: n - 1 }, (_, i) => `m${i}`)];
      for (const amt of [1, 2, 3, 99, 1_001, 1_234_567, 999_999_999]) {
        const items = [equal("X", amt), only("P", 7, members[n - 1])];
        const shares = splitBill(items, members, "mgr");
        expect(shares.reduce((s, x) => s + x.amount, 0)).toBe(sumItems(items));
      }
    }
  });

  it("an amount smaller than the number of people goes to the Manager", () => {
    expect(amounts([equal("Rounding", 3)])).toEqual({ mgr: 3 });
  });

  it("leaves out members who owe nothing", () => {
    expect(amounts([only("Parking", 120_000, "a")])).toEqual({ a: 120_000 });
  });

  it("trims labels", () => {
    expect(splitBill([equal("  Rent ", 4)], house, "mgr")[0].lines[0].label).toBe("Rent");
  });

  it.each([
    ["no items", [], house],
    ["a zero amount", [equal("Rent", 0)], house],
    ["a negative amount", [equal("Rent", -5)], house],
    ["a fractional amount", [equal("Rent", 10.5)], house],
    ["an implausibly large amount", [equal("Rent", 2_000_000_000)], house],
    ["an empty label", [equal(" ", 100)], house],
    ["a per-person item for a non-member", [only("Parking", 100, "stranger")], house],
    ["a house without its Manager", [equal("Rent", 100)], ["a", "b"]],
  ] as const)("rejects %s", (_name, items, members) => {
    expect(() => splitBill([...items], [...members], "mgr")).toThrow(SplitError);
  });

  it("rejects an unknown split type", () => {
    const bad = { label: "Rent", amount: 100, split: { type: "byRoom" } } as unknown as BillItem;
    expect(() => splitBill([bad], house, "mgr")).toThrow(SplitError);
  });
});
