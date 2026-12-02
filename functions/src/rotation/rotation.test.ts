import { describe, expect, it } from "vitest";
import { RotationState, dueAt, isDueOn, localDate, pickAssignee } from "./index";

const none = new Set<string>();
const start = (rotation: string[]): RotationState => ({ rotation, cursor: 0, owed: {} });

/** Run `times` picks with a busy set chosen per turn. */
function run(state: RotationState, times: number, busyAt: (turn: number) => string[] = () => []) {
  const out: (string | null)[] = [];
  for (let t = 0; t < times; t++) {
    const p = pickAssignee(state, new Set(busyAt(t)));
    out.push(p.assigneeId);
    state = p.state;
  }
  return { out, state };
}

describe("pickAssignee", () => {
  it("rotates in order and wraps around", () => {
    expect(run(start(["a", "b", "c"]), 7).out).toEqual(["a", "b", "c", "a", "b", "c", "a"]);
  });

  it("skips a busy member, who then owes one make-up turn", () => {
    const p = pickAssignee(start(["a", "b", "c"]), new Set(["a"]));
    expect(p.assigneeId).toBe("b");
    expect(p.skipped).toEqual(["a"]);
    expect(p.state.owed).toEqual({ a: 1 });
    expect(p.state.cursor).toBe(2);
  });

  it("make-up turn comes first once the member is free, without moving the cursor", () => {
    // Turn 0: a busy -> b. Turn 1: a free and owes -> a (make-up). Then c, a, b …
    const { out, state } = run(start(["a", "b", "c"]), 5, (t) => (t === 0 ? ["a"] : []));
    expect(out).toEqual(["b", "a", "c", "a", "b"]);
    expect(state.owed).toEqual({});
  });

  it("everyone does the same number of turns over a full cycle despite a busy week", () => {
    const busyWeek = (t: number) => (t < 3 ? ["b"] : []);
    const { out } = run(start(["a", "b", "c", "d"]), 12, busyWeek);
    const count = (u: string) => out.filter((x) => x === u).length;
    expect(["a", "b", "c", "d"].map(count)).toEqual([3, 3, 3, 3]);
  });

  it("an owing member who is still busy keeps owing; the next free member goes", () => {
    const s: RotationState = { rotation: ["a", "b", "c"], cursor: 1, owed: { a: 1 } };
    const p = pickAssignee(s, new Set(["a"]));
    expect(p.assigneeId).toBe("b");
    expect(p.state.owed).toEqual({ a: 1 });
  });

  it("several busy members each owe one", () => {
    const p = pickAssignee(start(["a", "b", "c", "d"]), new Set(["a", "b"]));
    expect(p.assigneeId).toBe("c");
    expect(p.state.owed).toEqual({ a: 1, b: 1 });
  });

  it("nobody is assigned when everyone is busy, and nothing changes", () => {
    const s = start(["a", "b"]);
    const p = pickAssignee(s, new Set(["a", "b"]));
    expect(p.assigneeId).toBeNull();
    expect(p.state).toEqual(s);
  });

  it("an empty rotation assigns nobody", () => {
    expect(pickAssignee(start([]), none).assigneeId).toBeNull();
  });

  it("clamps a stale cursor after the rotation shrinks", () => {
    const p = pickAssignee({ rotation: ["a", "b"], cursor: 5, owed: {} }, none);
    expect(p.assigneeId).toBe("b");
  });

  it("does not mutate its input", () => {
    const s: RotationState = { rotation: ["a", "b"], cursor: 0, owed: { a: 1 } };
    const copy = structuredClone(s);
    pickAssignee(s, new Set(["b"]));
    expect(s).toEqual(copy);
  });
});

describe("schedules and dates (UTC+7)", () => {
  it("uses the Vietnam calendar date, not UTC", () => {
    // 2026-12-01 18:30 UTC is 2026-12-02 01:30 in Vietnam (a Wednesday).
    const d = localDate(new Date("2026-12-01T18:30:00Z"));
    expect(d.iso).toBe("2026-12-02");
    expect(d.isoWeekday).toBe(3);
  });

  it("computes ISO weeks, including across the new year", () => {
    expect(localDate(new Date("2026-12-02T03:00:00Z")).isoWeek).toBe("2026-W49");
    expect(localDate(new Date("2027-01-01T03:00:00Z")).isoWeek).toBe("2026-W53");
    expect(localDate(new Date("2027-01-04T03:00:00Z")).isoWeek).toBe("2027-W01");
  });

  it("weekly and monthly schedules", () => {
    const wed = localDate(new Date("2026-12-02T03:00:00Z"));
    expect(isDueOn({ type: "weekly", days: [1, 3, 5] }, wed)).toBe(true);
    expect(isDueOn({ type: "weekly", days: [2, 4] }, wed)).toBe(false);
    expect(isDueOn({ type: "monthly", day: 2 }, wed)).toBe(true);
    expect(isDueOn({ type: "monthly", day: 1 }, wed)).toBe(false);
  });

  it("due time is 22:00 Vietnam time", () => {
    expect(dueAt("2026-12-02").toISOString()).toBe("2026-12-02T15:00:00.000Z");
  });
});
