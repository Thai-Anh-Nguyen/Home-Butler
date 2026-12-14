import { describe, expect, it } from "vitest";
import { daysBetween, deadlinePhase, defaultDeadline, dueAt, isDueOn, localDate, monthKey, parseClock } from "./index";

describe("house dates (UTC+7)", () => {
  it("uses the Vietnam calendar date and hour, not UTC", () => {
    // 2026-12-01 18:30 UTC is 2026-12-02 01:30 in Vietnam (a Wednesday).
    const d = localDate(new Date("2026-12-01T18:30:00Z"));
    expect(d).toMatchObject({ iso: "2026-12-02", year: 2026, month: 12, day: 2, isoWeekday: 3, hour: 1 });
  });

  it("Sunday is weekday 7", () => {
    expect(localDate(new Date("2026-12-06T03:00:00Z")).isoWeekday).toBe(7);
  });

  it("month key follows house time across the year end", () => {
    expect(monthKey(new Date("2026-12-31T17:30:00Z"))).toBe("2027-01");
  });

  it("weekly and monthly schedules", () => {
    const wed = localDate(new Date("2026-12-02T03:00:00Z"));
    expect(isDueOn({ type: "weekly", days: [1, 3, 5] }, wed)).toBe(true);
    expect(isDueOn({ type: "weekly", days: [2, 4] }, wed)).toBe(false);
    expect(isDueOn({ type: "monthly", day: 2 }, wed)).toBe(true);
    expect(isDueOn({ type: "monthly", day: 1 }, wed)).toBe(false);
  });

  it("a monthly day past the month's end falls on its last day", () => {
    const feb28 = localDate(new Date("2027-02-28T03:00:00Z"));
    expect(isDueOn({ type: "monthly", day: 31 }, feb28)).toBe(true);
    expect(isDueOn({ type: "monthly", day: 30 }, feb28)).toBe(true);
    expect(isDueOn({ type: "monthly", day: 28 }, feb28)).toBe(true);
    const feb27 = localDate(new Date("2027-02-27T03:00:00Z"));
    expect(isDueOn({ type: "monthly", day: 31 }, feb27)).toBe(false);
    const dec30 = localDate(new Date("2026-12-30T03:00:00Z"));
    expect(isDueOn({ type: "monthly", day: 31 }, dec30)).toBe(false);
  });

  it("due time is at the given hour, Vietnam time", () => {
    expect(dueAt("2026-12-02", 22).toISOString()).toBe("2026-12-02T15:00:00.000Z");
    expect(dueAt("2026-12-02", 6).toISOString()).toBe("2026-12-01T23:00:00.000Z");
  });

  it("days between", () => {
    expect(daysBetween(new Date("2026-12-01T00:00:00Z"), new Date("2026-12-03T23:00:00Z"))).toBe(2);
  });
});

describe("parseClock", () => {
  it("reads HH:MM", () => {
    expect(parseClock("16:00")).toEqual({ hour: 16, minute: 0 });
    expect(parseClock("09:30")).toEqual({ hour: 9, minute: 30 });
  });

  it.each(["9:00", "24:00", "16:60", "4pm", ""])("rejects %s", (bad) => {
    expect(() => parseClock(bad)).toThrow();
  });
});

describe("defaultDeadline (house setting: day 5, 16:00)", () => {
  it("a bill posted on the 4th is due the 5th at 4 PM", () => {
    expect(defaultDeadline(new Date("2026-12-04T05:00:00Z"), 5, "16:00").toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });

  it("a bill posted after the 5th is due on the 5th of next month", () => {
    expect(defaultDeadline(new Date("2026-12-20T05:00:00Z"), 5, "16:00").toISOString()).toBe("2027-01-05T09:00:00.000Z");
  });

  it("a bill posted on the 5th after 4 PM rolls to next month", () => {
    // 2026-12-05 17:00 Vietnam
    expect(defaultDeadline(new Date("2026-12-05T10:00:00Z"), 5, "16:00").toISOString()).toBe("2027-01-05T09:00:00.000Z");
  });

  it("a bill posted on the 5th before 4 PM is due that day", () => {
    expect(defaultDeadline(new Date("2026-12-05T01:00:00Z"), 5, "16:00").toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });

  it("uses house time near midnight", () => {
    // 2026-12-04 23:30 Vietnam = 16:30 UTC on the 4th → still before the 5th
    expect(defaultDeadline(new Date("2026-12-04T16:30:00Z"), 5, "16:00").toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });

  it("day 31 is the last day of shorter months", () => {
    // posted 1 Feb 2027 → 28 Feb; posted 1 Mar → 31 Mar; leap year 2028 → 29 Feb
    expect(defaultDeadline(new Date("2027-02-01T05:00:00Z"), 31, "16:00").toISOString()).toBe("2027-02-28T09:00:00.000Z");
    expect(defaultDeadline(new Date("2027-03-01T05:00:00Z"), 31, "16:00").toISOString()).toBe("2027-03-31T09:00:00.000Z");
    expect(defaultDeadline(new Date("2028-02-10T05:00:00Z"), 30, "16:00").toISOString()).toBe("2028-02-29T09:00:00.000Z");
  });

  it("after a clamped day passes, rolls to the next month's day", () => {
    // 28 Feb 2027 17:00 Vietnam, setting 31 → 31 Mar
    expect(defaultDeadline(new Date("2027-02-28T10:00:00Z"), 31, "16:00").toISOString()).toBe("2027-03-31T09:00:00.000Z");
  });

  it.each([0, 32, 2.5])("rejects deadline day %s", (day) => {
    expect(() => defaultDeadline(new Date(), day, "16:00")).toThrow();
  });
});

describe("deadlinePhase", () => {
  const deadline = new Date("2026-12-05T09:00:00Z"); // 5 Dec 16:00 Vietnam

  it("before deadline day", () => {
    expect(deadlinePhase(deadline, new Date("2026-12-04T12:00:00Z"))).toBe("before");
  });

  it("deadline day before 09:00 is still before", () => {
    expect(deadlinePhase(deadline, new Date("2026-12-05T01:59:00Z"))).toBe("before"); // 08:59
  });

  it("deadline day from 09:00 is the reminder window", () => {
    expect(deadlinePhase(deadline, new Date("2026-12-05T02:00:00Z"))).toBe("remind"); // 09:00
    expect(deadlinePhase(deadline, new Date("2026-12-05T08:59:00Z"))).toBe("remind"); // 15:59
  });

  it("at and after the deadline is late", () => {
    expect(deadlinePhase(deadline, deadline)).toBe("late");
    expect(deadlinePhase(deadline, new Date("2026-12-09T00:00:00Z"))).toBe("late");
  });

  it("a deadline before 09:00 skips the reminder window", () => {
    const early = new Date("2026-12-05T00:00:00Z"); // 07:00 Vietnam
    expect(deadlinePhase(early, new Date("2026-12-04T23:30:00Z"))).toBe("before");
    expect(deadlinePhase(early, early)).toBe("late");
  });
});
