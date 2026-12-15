/**
 * Firestore document shapes (docs/architecture.md §4). Paths are relative to
 * `houses/{houseId}` unless they start with a top-level collection.
 *
 * Timestamps are Firestore Timestamps in storage; they're typed loosely here
 * so this file has no Firebase import and the web app can copy it as is.
 */
import type { Schedule } from "./schedule";
import type { BillItem, ShareLine } from "./splitter";
import type { ShareStatus } from "./reconcile";

export type { Schedule, BillItem, ShareLine, ShareStatus };

type Timestamp = unknown;

/** users/{uid}: one house per user. Functions only. */
export interface UserDoc {
  houseId: string;
}

/** zaloGroups/{zaloGroupId}: lets the webhook find the house. Functions only. */
export interface ZaloGroupDoc {
  houseId: string;
}

/** botMessages/{zaloMessageId}: webhook de-duplication. Functions only; deleted after a day. */
export interface BotMessageDoc {
  at: Timestamp;
}

export interface HouseSettings {
  /** 1–31; in shorter months, the last day */
  billDeadlineDay: number;
  /** "HH:MM", house time */
  billDeadlineTime: string;
  /** Only "Asia/Ho_Chi_Minh" is supported for now. */
  timeZone: string;
}

export const DEFAULT_SETTINGS: HouseSettings = {
  billDeadlineDay: 5,
  billDeadlineTime: "16:00",
  timeZone: "Asia/Ho_Chi_Minh",
};

/** houses/{houseId} */
export interface HouseDoc {
  name: string;
  managerId: string;
  inviteCode: string;
  /** Storage path of the payee's QR image (houses/{h}/qr/…). */
  qrImagePath: string | null;
  /** Set by a Manager-only callable together with zaloGroups/{id}. */
  zaloGroupId: string | null;
  settings: HouseSettings;
  /** The number the next bill gets (`/b/7`). Functions only. */
  nextBillNo: number;
  createdAt: Timestamp;
}

export type Role = "manager" | "member";

/** members/{uid} */
export interface MemberDoc {
  displayName: string;
  /** Short name for commands ("Nhat"). Set by the Manager. */
  nickname: string;
  role: Role;
  fcmTokens: string[];
  /** Linked Zalo account. Manager-only, via callable. */
  zaloUserId: string | null;
  /** Names the Manager stored for matching "@…" text in commands. */
  mentionNames: string[];
  joinedAt: Timestamp;
}

/** zaloUnknown/{zaloUserId}: senders waiting for the Manager to link them. Webhook only. */
export interface ZaloUnknownDoc {
  displayName: string;
  lastSeenAt: Timestamp;
}

export type ChoreKind = "onCall" | "rotation" | "everyone";

/** chores/{choreId}. Functions only (saveChore keeps the queue consistent). */
export interface ChoreDoc {
  name: string;
  /** One lowercase word used in commands: "trash". Unique in the house. */
  keyword: string;
  kind: ChoreKind;
  /** Members in turn order; front = whose turn. All chore members, each once. */
  queue: string[];
  /** rotation and everyone kinds. Everyone kind is monthly only. */
  schedule: Schedule | null;
  /** Hour (house time) a scheduled task is due. */
  dueHour: number | null;
  /** onCall only: remind if nobody said done in this many days; null = off. */
  remindAfterDays: number | null;
  /** onCall: when it was last done, and last reminded (for remindAfterDays). */
  lastDoneAt: Timestamp | null;
  lastRemindedAt: Timestamp | null;
  active: boolean;
}

export type TaskStatus = "todo" | "done" | "overdue";

/** choreTasks/{choreId}_{YYYY-MM-DD}: scheduled kinds only. Functions only. */
export interface ChoreTaskDoc {
  choreId: string;
  date: string;
  due: Timestamp;
  /** rotation: the front of the queue at creation; everyone: all chore members. */
  assigneeIds: string[];
  status: TaskStatus;
  doneBy: string | null;
  doneAt: Timestamp | null;
  /** everyone kind: members unticked as absent (they got a missed mark). */
  absentIds: string[];
  /** everyone kind: the next-morning reminder for an unmarked task was sent. */
  remindedAt: Timestamp | null;
}

export type ChoreEventType = "done" | "missed" | "undo";
export type FlagStatus = "open" | "dismissed" | "upheld";

/** choreEvents/{id}: the chore history. Functions only. */
export interface ChoreEventDoc {
  choreId: string;
  taskId: string | null;
  type: ChoreEventType;
  /** Who it's about: the doer, or the member who missed. */
  memberId: string;
  /** Who recorded it (the doer, someone else, or a function). */
  by: string | null;
  at: Timestamp;
  /** Events written by one markDone call share a batch id (undo reverts the batch). */
  batchId: string;
  /** Storage path of the optional proof photo; cleared after 7 days. */
  photoPath: string | null;
  /** The queue before this event, so undo is exact. */
  queueBefore: string[];
  /** Set once undone (by undo or an upheld flag). */
  undone: boolean;
  flag: { by: string; at: Timestamp; status: FlagStatus } | null;
}

/** scores/{uid}_{YYYY-MM}. Functions only; older than 12 months deleted. */
export interface ScoreDoc {
  memberId: string;
  month: string;
  choresDone: number;
  choresMissed: number;
  billsLate: number;
}

export type BillStatus = "open" | "settled";

/** bills/{billId}. Functions only. */
export interface BillDoc {
  /** Per-house number for links and commands: /b/7, `paid 7`. */
  no: number;
  title: string;
  payeeId: string;
  items: BillItem[];
  total: number;
  deadline: Timestamp | null;
  /** Storage paths of the bill photos posted to the group. */
  photoPaths: string[];
  status: BillStatus;
  /** Human-readable log lines, e.g. "Nhat: reset after edit, was paid 2,797,000". */
  history: { at: Timestamp; text: string }[];
  /** The deadline-day reminder and the late post were sent (each once). */
  remindedAt: Timestamp | null;
  lateProcessedAt: Timestamp | null;
  createdBy: string;
  createdAt: Timestamp;
  settledAt: Timestamp | null;
}

/** shares/{billId}_{uid}. Functions only. */
export interface ShareDoc {
  billId: string;
  no: number;
  memberId: string;
  amount: number;
  lines: ShareLine[];
  status: ShareStatus;
  /** Missed the deadline. Stays after payment. */
  late: boolean;
  /** Storage path of the optional transfer receipt. */
  receiptPath: string | null;
  paidAt: Timestamp | null;
  acceptedAt: Timestamp | null;
  acceptedBy: string | null;
}

/** rules/{ruleId}. Manager writes. */
export interface RuleDoc {
  order: number;
  text: string;
  updatedAt: Timestamp;
}

export type SuggestionStatus = "open" | "resolved";

/** suggestions/{id}. Author creates; Manager resolves; deleted a day after resolving. */
export interface SuggestionDoc {
  /** null = General */
  ruleId: string | null;
  authorId: string;
  text: string;
  status: SuggestionStatus;
  createdAt: Timestamp;
  resolvedAt: Timestamp | null;
}
