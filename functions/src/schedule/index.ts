/**
 * Pure house-time helpers (architecture §3.2, §3.3). No I/O.
 *
 * The house runs on Vietnam time, UTC+7 all year (no DST). It's the only
 * time zone supported for now (house settings store it for later).
 */

export type Schedule =
  | { type: "weekly"; days: number[] } // ISO weekdays, 1 = Monday … 7 = Sunday
  | { type: "monthly"; day: number }; // 1–31; in shorter months, the last day

export interface LocalDate {
  /** YYYY-MM-DD */
  iso: string;
  year: number;
  month: number;
  day: number;
  /** 1 = Monday … 7 = Sunday */
  isoWeekday: number;
  /** 0–23 */
  hour: number;
}

export const HOUSE_UTC_OFFSET_HOURS = 7;
const HOUR_MS = 3_600_000;

/** The house-local calendar date and hour at instant `now`. */
export function localDate(now: Date, offsetHours = HOUSE_UTC_OFFSET_HOURS): LocalDate {
  const t = new Date(now.getTime() + offsetHours * HOUR_MS);
  const year = t.getUTCFullYear();
  const month = t.getUTCMonth() + 1;
  const day = t.getUTCDate();
  return {
    iso: `${year}-${pad(month)}-${pad(day)}`,
    year,
    month,
    day,
    isoWeekday: t.getUTCDay() === 0 ? 7 : t.getUTCDay(),
    hour: t.getUTCHours(),
  };
}

/** "YYYY-MM" for the scoreboard. */
export function monthKey(now: Date): string {
  const d = localDate(now);
  return `${d.year}-${pad(d.month)}`;
}

/** Days in a month (month 1–12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Day-of-month `day` (1–31) in this month: the 31st means the last day in shorter months. */
export function clampDay(year: number, month: number, day: number): number {
  return Math.min(day, daysInMonth(year, month));
}

/** Is a chore with this schedule due on the given local date? */
export function isDueOn(schedule: Schedule, date: LocalDate): boolean {
  if (schedule.type === "weekly") return schedule.days.includes(date.isoWeekday);
  return date.day === clampDay(date.year, date.month, schedule.day);
}

/** The instant a task on local date `iso` is due, at `hour` house time. */
export function dueAt(iso: string, hour: number, offsetHours = HOUSE_UTC_OFFSET_HOURS): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - offsetHours));
}

/** Parse "HH:MM" (24 h). Throws on anything else. */
export function parseClock(text: string): { hour: number; minute: number } {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  if (!m) throw new Error(`Not a time: "${text}"`);
  return { hour: Number(m[1]), minute: Number(m[2]) };
}

/**
 * The default bill deadline from house settings: the next day-of-month `day`
 * at `clock` house time that is after `now`. Created on 4 Dec → 5 Dec 16:00;
 * created on 28 Dec → 5 Jan 16:00. Day 31 means the last day of shorter months.
 */
export function defaultDeadline(now: Date, day: number, clock: string, offsetHours = HOUSE_UTC_OFFSET_HOURS): Date {
  if (!Number.isInteger(day) || day < 1 || day > 31) throw new Error(`Deadline day must be 1–31, got ${day}`);
  const { hour, minute } = parseClock(clock);
  const today = localDate(now, offsetHours);
  for (let add = 0; add < 2; add++) {
    const first = new Date(Date.UTC(today.year, today.month - 1 + add, 1)); // rolls over the year
    const y = first.getUTCFullYear();
    const m = first.getUTCMonth() + 1;
    const candidate = new Date(Date.UTC(y, m - 1, clampDay(y, m, day), hour - offsetHours, minute));
    if (candidate.getTime() > now.getTime()) return candidate;
  }
  throw new Error("unreachable");
}

/** The hour (house time) of the morning-of reminder on deadline day. */
export const DEADLINE_REMINDER_HOUR = 9;

export type DeadlinePhase = "before" | "remind" | "late";

/**
 * Where `now` is relative to a bill deadline:
 * - `late`: at or after the deadline.
 * - `remind`: on deadline day (house time), from 09:00 until the deadline.
 * - `before`: anything earlier.
 * The hourly job acts on a phase once and records that it did.
 */
export function deadlinePhase(deadline: Date, now: Date, offsetHours = HOUSE_UTC_OFFSET_HOURS): DeadlinePhase {
  if (now.getTime() >= deadline.getTime()) return "late";
  const today = localDate(now, offsetHours);
  if (today.iso === localDate(deadline, offsetHours).iso && today.hour >= DEADLINE_REMINDER_HOUR) return "remind";
  return "before";
}

/** Whole days between two instants (floor), for "remind if nobody said done in N days". */
export function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / (24 * HOUR_MS));
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
