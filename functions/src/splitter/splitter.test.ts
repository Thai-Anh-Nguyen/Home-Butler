import { describe, expect, it } from "vitest";
import { BillItem, SplitError, splitBill, sumItems } from "./index";

const house = ["mgr", "a", "b", "c"];
const everyone = (label: string, amount: number): BillItem => ({ label, amount, memberIds: [...house] });
const ticked = (label: string, amount: number, ...memberIds: string[]): BillItem => ({ label, amount, memberIds });
const amounts = (items: BillItem[], members = house, payee = "mgr") =>
  Object.fromEntries(splitBill(items, members, payee).map((s) => [s.memberId, s.amount]));

describe("splitBill", () => {
  it("splits an evenly divisible item among everyone", () => {
    expect(amounts([everyone("Rent", 8_000_000)])).toEqual({ mgr: 2_000_000, a: 2_000_000, b: 2_000_000, c: 2_000_000 });
  });

  it("gives the leftover đồng to the payee when ticked", () => {
    // 100,003 / 4 = 25,000 r 3
    expect(amounts([everyone("Water", 100_003)])).toEqual({ mgr: 25_003, a: 25_000, b: 25_000, c: 25_000 });
  });

  it("splits an item only among the ticked members (parking for three)", () => {
    expect(amounts([ticked("Parking", 97_200, "mgr", "a", "b")])).toEqual({ mgr: 32_400, a: 32_400, b: 32_400 });
  });

  it("gives the leftover to the first ticked member in house order when the payee isn't ticked", () => {
    // 100 / 3 = 33 r 1; ticked out of order on purpose
    expect(amounts([ticked("Snacks", 100, "c", "a", "b")])).toEqual({ a: 34, b: 33, c: 33 });
  });

  it("charges a one-person item to that person only", () => {
    expect(amounts([everyone("Wifi", 200_000), ticked("Parking", 120_000, "b")])).toEqual({
      mgr: 50_000, a: 50_000, b: 170_000, c: 50_000,
    });
  });

  it("works with a payee other than the first member", () => {
    expect(amounts([everyone("Water", 10)], house, "b")).toEqual({ mgr: 2, a: 2, b: 4, c: 2 });
  });

  it("keeps a line per item so each person sees what they pay for", () => {
    const b = splitBill([everyone("Wifi", 200_000), ticked("Parking", 120_000, "b")], house, "mgr").find((s) => s.memberId === "b")!;
    expect(b.lines).toEqual([
      { label: "Wifi", amount: 50_000 },
      { label: "Parking", amount: 120_000 },
    ]);
  });

  it("returns shares in house order, whatever the tick order", () => {
    expect(splitBill([ticked("X", 30, "c", "a", "mgr")], house, "mgr").map((s) => s.memberId)).toEqual(["mgr", "a", "c"]);
  });

  it("shares always sum exactly to the items, across awkward amounts", () => {
    for (const n of [1, 2, 3, 4, 5, 7]) {
      const members = ["mgr", ...Array.from({ length: n - 1 }, (_, i) => `m${i}`)];
      for (const amt of [1, 2, 3, 99, 1_001, 1_234_567, 999_999_999]) {
        const items = [
          { label: "X", amount: amt, memberIds: members },
          { label: "Y", amount: amt + 1, memberIds: members.slice(1).length ? members.slice(1) : members },
          ticked("P", 7, members[n - 1]),
        ];
        const shares = splitBill(items, members, "mgr");
        expect(shares.reduce((s, x) => s + x.amount, 0)).toBe(sumItems(items));
      }
    }
  });

  it("an amount smaller than the number of people goes to the payee", () => {
    expect(amounts([everyone("Rounding", 3)])).toEqual({ mgr: 3 });
  });

  it("leaves out members who owe nothing", () => {
    expect(amounts([ticked("Parking", 120_000, "a")])).toEqual({ a: 120_000 });
  });

  it("trims labels", () => {
    expect(splitBill([everyone("  Rent ", 4)], house, "mgr")[0].lines[0].label).toBe("Rent");
  });

  it.each([
    ["no items", [], house],
    ["a zero amount", [everyone("Rent", 0)], house],
    ["a negative amount", [everyone("Rent", -5)], house],
    ["a fractional amount", [everyone("Rent", 10.5)], house],
    ["an implausibly large amount", [everyone("Rent", 2_000_000_000)], house],
    ["an empty label", [everyone(" ", 100)], house],
    ["an item with nobody ticked", [ticked("Parking", 100)], house],
    ["an item ticked for a non-member", [ticked("Parking", 100, "stranger")], house],
    ["an item ticking someone twice", [ticked("Parking", 100, "a", "a")], house],
    ["a house without its payee", [ticked("Rent", 100, "a")], ["a", "b"]],
  ] as const)("rejects %s", (_name, items, members) => {
    expect(() => splitBill(items.map((i) => ({ ...i, memberIds: [...i.memberIds] })), [...members], "mgr")).toThrow(SplitError);
  });

  it("rejects an item without a member list", () => {
    const bad = { label: "Rent", amount: 100 } as unknown as BillItem;
    expect(() => splitBill([bad], house, "mgr")).toThrow(SplitError);
  });
});
