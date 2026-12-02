/**
 * Pure chore rotation and scheduling (architecture §5). No I/O.
 *
 * Rotation rule:
 *  1. A member who owes a make-up turn and is not busy takes the next task
 *     first (earliest in rotation order from the cursor). The cursor does not move.
 *  2. Otherwise walk the rotation from the cursor. Busy members are skipped and
 *     each skip adds one owed make-up turn. The first free member is assigned and
 *     the cursor moves past them.
 *  3. If everyone is busy, nobody is assigned and nothing changes.
 */

export type Schedule =
  | { type: "weekly"; days: number[] } // ISO weekdays, 1 = Monday … 7 = Sunday
  | { type: "monthly"; day: number }; // 1–28

export interface RotationState {
  /** Member uids in rotation order. */
  rotation: string[];
  /** Index into `rotation` of the next member to consider. */
  cursor: number;
  /** Make-up turns owed, by uid. */
  owed: Record<string, number>;
}

export interface Pick {
  assigneeId: string | null;
  state: RotationState;
  /** Members skipped this time because they were busy. */
  skipped: string[];
}

export function pickAssignee(state: RotationState, busy: ReadonlySet<string>): Pick {
  const { rotation } = state;
  const n = rotation.length;
  const owed = { ...state.owed };
  const cursor = n === 0 ? 0 : ((state.cursor % n) + n) % n;
  const unchanged = { assigneeId: null, state: { rotation, cursor, owed }, skipped: [] };
  if (n === 0) return unchanged;

  // 1. Make-up turns first.
  for (let i = 0; i < n; i++) {
    const uid = rotation[(cursor + i) % n];
    if ((owed[uid] ?? 0) > 0 && !busy.has(uid)) {
      owed[uid] -= 1;
      if (owed[uid] === 0) delete owed[uid];
      return { assigneeId: uid, state: { rotation, cursor, owed }, skipped: [] };
    }
  }

  // 2. Normal turn, skipping busy members.
  const skipped: string[] = [];
  for (let i = 0; i < n; i++) {
    const index = (cursor + i) % n;
    const uid = rotation[index];
    if (busy.has(uid)) {
      skipped.push(uid);
      continue;
    }
    for (const s of skipped) owed[s] = (owed[s] ?? 0) + 1;
    return { assigneeId: uid, state: { rotation, cursor: (index + 1) % n, owed }, skipped };
  }

  // 3. Everyone busy.
  return unchanged;
}

/** Is a chore with this schedule due on the given local date? */
export function isDueOn(schedule: Schedule, date: LocalDate): boolean {
  if (schedule.type === "weekly") return schedule.days.includes(date.isoWeekday);
  return date.day === schedule.day;
}

export interface LocalDate {
  /** YYYY-MM-DD */
  iso: string;
  day: number;
  /** 1 = Monday … 7 = Sunday */
  isoWeekday: number;
  /** ISO week, e.g. "2026-W49" (matches busyWeeks.week) */
  isoWeek: string;
}

/** Vietnam is UTC+7 all year (no DST). */
export const HOUSE_UTC_OFFSET_HOURS = 7;

/** The house-local calendar date at instant `now`. */
export function localDate(now: Date, offsetHours = HOUSE_UTC_OFFSET_HOURS): LocalDate {
  const t = new Date(now.getTime() + offsetHours * 3600_000);
  const y = t.getUTCFullYear();
  const m = t.getUTCMonth() + 1;
  const d = t.getUTCDate();
  const isoWeekday = t.getUTCDay() === 0 ? 7 : t.getUTCDay();
  return {
    iso: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
    day: d,
    isoWeekday,
    isoWeek: isoWeekOf(y, m, d),
  };
}

function isoWeekOf(y: number, m: number, d: number): string {
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday); // Thursday of this week decides the year
  const weekYear = date.getUTCFullYear();
  const jan1 = Date.UTC(weekYear, 0, 1);
  const week = Math.ceil(((date.getTime() - jan1) / 86_400_000 + 1) / 7);
  return `${weekYear}-W${String(week).padStart(2, "0")}`;
}

/** The instant a task on local date `iso` is due (default 22:00 house time). */
export function dueAt(iso: string, hour = 22, offsetHours = HOUSE_UTC_OFFSET_HOURS): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hour - offsetHours));
}
