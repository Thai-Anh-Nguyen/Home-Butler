# HomeButler Architecture

HomeButler is a chore and bill butler for one student house that lives in a Zalo group. **The Zalo bot is the main way people use it**: housemates type short commands like `@Bot butler trash done` or `@Bot butler paid`, and the bot posts bills, reminders and deadline misses. The web app is the dashboard behind it: it is opened from short links in bot messages or from the iPhone Home Screen, and it holds everything that needs a form, a list or a photo.

**It never moves money.** Housemates pay the bill's payee (the Manager) with their own bank app; HomeButler shows the QR, tracks who said they paid, and lets the payee accept.

This file is the map: what the parts are, what each owns, and why. Read it before changing structure. Expensive or surprising decisions live in [`adr/`](adr/). The build order is in [PLAN.md](PLAN.md).

## 1. Scope

- **Actors:** Housemate; **Manager**, one per house, a Housemate who also sets up chores, writes rules, posts bills, accepts payments, resolves flags and links Zalo accounts.
- **Built for one house first** (the owner's), then a demo house for the course. Niche by design: the defaults (bill deadline on the 5th at 4 PM, the bill post format) fit this house. House-specific values are data or settings, never code.
- **Sign-in:** email and password (Firebase Auth), long-lived sessions. The Manager signs each housemate in once per phone. Chosen over Google sign-in because OAuth redirects are unreliable inside an iOS Home Screen web app and inside Zalo's in-app browser.
- **Invites:** the Manager shares `https://<app>/?invite=CODE` (8 characters, no look-alikes).
- **In:** chores (three kinds, §3.2), flags and a 12-month scoreboard, bills with per-item member ticks, optional deadlines, edits with conflict handling, rules with suggestions, the Zalo bot, app push, house settings.
- **Later:** Gemini reading bill photos (fills the same manual form), Vietnamese bot messages, a housemate posting their own expense (the bill already has a payee), busy-week skips, avatar and password settings.
- **Out:** handling money; fines or consequences for missed marks (they are counted for fun only); Android-specific work; public multi-house release.

## 2. Style

Layered client–server on Firebase, with event-driven and scheduled Cloud Functions. Two front doors share one set of operations: the web app (via callables and realtime reads) and the Zalo bot (via a webhook). Neither door contains business rules.

```mermaid
flowchart TB
  subgraph Zalo["Zalo group"]
    U((Housemates))
    BOT[Zalo Bot Platform]
  end
  subgraph Client["Web app: React + TypeScript PWA"]
    UI["features: chores / bills / rules / house"]
    DATA["src/data (only Firebase SDK user)"]
    UI --> DATA
  end
  subgraph Firebase["Firebase"]
    AUTH[Auth]
    FS[(Firestore)]
    ST[(Storage)]
    FCM[Cloud Messaging]
    subgraph FN["Cloud Functions (TypeScript)"]
      CALL["callables"]
      HOOK["bot webhook: parse → command"]
      OPS["domain operations: chores / bills / rules / house"]
      SCHED["schedules + triggers"]
      NOTIFY["notify (only FCM + Zalo sender)"]
    end
  end
  GEM[Gemini API, later]
  U -- "@Bot butler …" --> BOT -- webhook --> HOOK
  DATA --> AUTH & FS & ST
  DATA -- callable --> CALL
  CALL & HOOK & SCHED --> OPS
  OPS <--> FS
  OPS --> NOTIFY
  NOTIFY -- "sendMessage / sendPhoto" --> BOT --> U
  NOTIFY --> FCM -. push .-> Client
  SCHED -.-> GEM
```

## 3. Domain

### 3.1 House and identity

- One house per user (`users/{uid}.houseId`), one Manager per house.
- Each member has a short **nickname** used in commands (`Nhat`), set by the Manager.
- **Zalo identity** (Manager-only, see §6):
  - The bot knows who wrote a message from the sender's Zalo user id, which Zalo puts in every webhook and housemates cannot change. The Manager links each Zalo id to a member in the app. Nobody else can create, change or remove a link.
  - When the Manager names someone in a command (`ok @Trương Phong`), Zalo delivers the tag **as text only**, with no account id (tested 2026-12-12). It is matched against that member's nickname and the **mention names** the Manager stored for them, ignoring case and accents. The bot never learns names on its own. An unmatched or ambiguous name gets "Who? Try: ok Phong", and nothing happens.
  - An unlinked sender gets "I don't know you yet; <Manager name> will link you" and is listed in the app for the Manager to link.
- **House settings** (Manager): name, QR image, default bill deadline (day **5**, **16:00**), time zone (`Asia/Ho_Chi_Minh`, the only one supported for now), linked Zalo group id.

### 3.2 Chores

A chore has a **keyword** (`trash`, `mop`, `clean`), a member list in order (the **queue**), and one of three kinds:

| Kind | Example | When | Who | Done means |
|---|---|---|---|---|
| **On-call** | trash | Whenever needed; no schedule, never overdue | Front of the queue | Whoever did it moves to the back of the queue |
| **Scheduled rotation** | mop | Weekly on chosen days, or monthly on a day 1–31 (the last day in shorter months); due at a set hour | Front of the queue when the task is created | Task done; the doer moves to the back |
| **Scheduled everyone** | monthly cleaning | Monthly on a day; due at a set hour | All members | One person marks it done for everyone, unticking anyone absent |

**The queue rule** replaces the old cursor and make-up-turn bookkeeping: *the doer goes to the back, everyone else keeps their place.* If Phong covers for Nhat, Nhat stays at the front and owes nothing to anyone, and Phong gets the credit.

- **Nudge:** `trash full` tags whoever is at the front. On-call chores have an optional "remind if nobody has said done in N days" setting, off by default.
- **Overdue (scheduled rotation):** a task still not done at its due time becomes overdue, and the assignee gets a missed mark. It stays open and can still be done.
- **Everyone kind:** whoever marks it done unticks anyone who didn't take part, and those people get a missed mark. If nobody marks it by the due time, the bot reminds the group the next morning. Nobody is marked missed automatically.
- **Proof** photos are optional and deleted after 7 days.
- **Flags:** any member can flag a "done". The Manager **dismisses** it (the done stands) or **upholds** it (the done is undone, the queue goes back to where it was, and the doer gets a missed mark). If others have done the chore since, the queue can't simply go back, so the doer moves to the front instead. On an everyone chore, upholding affects only the flagged person.
- **Undo:** the Manager can undo the last done on any chore without a flag, to fix mistakes.
- **Scoreboard:** per member per month: chores done, chores missed, bills late. Kept 12 months and only displayed; nothing acts on it.

### 3.3 Bills

There is one kind of bill. It has a short per-house number (`/b/7`), a title, a **payee** (always the Manager for now), photos, items, an optional deadline, and one **share** per member.

- **Items:** label, amount, and the **members ticked** for it. The app has an "Everyone" tick that ticks them all.
- **Split:** each item is divided equally among its ticked members. Leftover đồng go to the payee if ticked, otherwise to the first ticked member in house order. A member's share is the sum of their item parts, with the lines kept for display.
- **Deadline:** optional, prefilled from house settings.
  - On the morning of the deadline (09:00), the bot reminds whoever is unpaid.
  - When the deadline passes, the bot posts "<name> missed the bill deadline, cc <Manager>", and each unpaid member gets a push and a **late mark**.
  - The bill stays open as usual.

**Share states**

| From | To | By |
|---|---|---|
| unpaid | pending | The member: app "I've paid" (optional receipt photo) or `@Bot butler paid` (receipt added in the app afterwards) |
| pending | paid | The payee: app Accept, `ok <name>`, `ok all` |
| unpaid | paid | The payee, directly (the member forgot to say so) |
| pending, paid | unpaid | A confirmed edit changed their amount (below) |

- "Late" is a mark on the share, not a state, and it stays after payment.
- The payee's own share is created paid.
- The bill is **open** while any share is not paid and **settled** when all are. It returns to open if an edit makes a share unpaid.

**Editing and deleting.** An edit re-runs the split and compares each member's old and new amount (`reconcileShares`, a pure, fully tested function):

| Old status | Amount changed? | Result |
|---|---|---|
| any | no | Unchanged |
| unpaid | yes | New amount, still unpaid |
| pending or paid | yes | **Conflict** |
| (new to the bill) | yes | Added, unpaid |
| unpaid, now removed | yes | Share removed |
| pending or paid, now removed | yes | **Conflict** (needs a refund) |

- **Without conflicts, the edit saves at once.** With conflicts, nothing is written; the app shows the payee the list ("Nhat paid 2,797,000 → now 2,810,000. Settled outside the app?").
- **Confirming** saves the edit. Conflicted shares become unpaid at the new amount, or are removed. A history line is kept per reset ("Nhat: reset after edit, was paid 2,797,000"). Each reset member gets their own notice of the old and new amount.
- **Deleting** is an edit to zero for everyone: immediate if only the payee has paid, otherwise the same confirmation.

**Commands target "the open bill".** If two bills are open, the bot asks "Which one? `paid 7` or `paid 8`".

### 3.4 Rules

- The house rules are a **numbered list** the Manager writes and reorders.
- Any member can add a **suggestion**, attached to one rule or to "General". Suggestions show beside their rule.
- The Manager taps **Resolve** after editing the rules, which hides the suggestion. Resolved suggestions are deleted a day later.

### 3.5 Bot commands

Every command starts with `@Bot butler` (the bot only receives messages that mention it). English first, case- and accent-insensitive. Every command gets a one-line reply; the bot never chats back and forth (the free plan has a monthly message quota).

| Command | Who | Effect |
|---|---|---|
| `<chore> done` | anyone | On-call: the queue rule. Scheduled: completes the open task. Everyone kind: done for all (unticking absentees is app-only) |
| `<chore> full` | anyone | Tags whoever's turn it is |
| `turns` | anyone | Whose turn it is for every chore |
| `flag <chore>` | anyone | Flags the last done for the Manager |
| `undo <chore>` | Manager | Undoes the last done |
| `paid` | member | Their share → pending; the reply links to the bill for adding a receipt |
| `ok <name>` / `ok all` | payee | Accept (from unpaid or pending) |
| `bill` | anyone | Who still owes on the open bill |
| `help` | anyone | The list |

An unknown command gets "Try: trash done, paid, turns, help". Resolving flags, unticking absentees and **all photos** (receipts, chore proof) stay in the app: Zalo can't send a photo and an @mention in one message, so the bot never receives photos.

### 3.6 Who hears what

The bot posts group news. App push is the personal ping, since bot messages cannot truly @mention anyone.

| Event | Bot (group) | Push |
|---|---|---|
| Bill posted | photos + QR + each amount + deadline + `/b/<no>` link | everyone |
| `paid` claimed | reply | payee |
| Deadline morning | reminder listing the unpaid | unpaid members |
| Deadline missed | "<name> missed…, cc <Manager>" | each late member + Manager |
| Bill settled | ✅ | none |
| Edit reset a share | "Bill 7 updated" | each reset member: old → new amount |
| Scheduled chore assigned | that morning | assignee |
| Scheduled chore overdue | yes | assignee |
| `<chore> full` | reply tagging the front of the queue | front of the queue |
| Flag raised / resolved | yes | Manager / the flagged member |

## 4. Data model

Firestore. Everything is scoped under a house except the two lookup indexes. Ids are opaque unless noted.

| Path | Key fields | Notes |
|---|---|---|
| `users/{uid}` | houseId | One house per user; written only by functions |
| `zaloGroups/{zaloGroupId}` | houseId | Lets the webhook find the house; written only by functions |
| `houses/{h}` | name, managerId, inviteCode, qrImagePath, zaloGroupId, settings {billDeadlineDay, billDeadlineTime, timeZone}, nextBillNo | |
| `…/members/{uid}` | displayName, nickname, role, fcmTokens, zaloUserId, mentionNames[] | Zalo fields are Manager-only, via a callable |
| `…/zaloUnknown/{zaloUserId}` | displayName, lastSeenAt | Senders waiting to be linked; written only by the webhook |
| `…/chores/{choreId}` | name, keyword, kind, queue[uid], schedule?, dueHour?, remindAfterDays?, active | The queue is written only by functions |
| `…/choreTasks/{choreId}_{date}` | choreId, due, assigneeIds[], status (`todo`\|`done`\|`overdue`), doneBy, doneAt, absentIds[] | Scheduled kinds only; idempotent id |
| `…/choreEvents/{id}` | choreId, taskId?, type (`done`\|`missed`\|`undo`), memberId, by, at, batchId, photoPath?, queueBefore[], undone, flag? {by, at, status (`open`\|`dismissed`\|`upheld`)} | The history; `queueBefore` makes undo exact |
| `…/scores/{uid}_{YYYY-MM}` | choresDone, choresMissed, billsLate | Written only by functions; older than 12 months deleted |
| `…/bills/{billId}` | no, title, payeeId, items[] {label, amount, memberIds[]}, total, deadline?, photoPaths[], status (`open`\|`settled`), history[], createdBy | Written only by functions |
| `…/shares/{billId}_{uid}` | billId, no, memberId, amount, lines[], status, late, receiptPath?, paidAt, acceptedAt, acceptedBy | Written only by functions (`markPaid`, `acceptPayment`, `saveBill`) |
| `…/rules/{ruleId}` | order, text, updatedAt | Manager writes |
| `…/suggestions/{id}` | ruleId \| null, authorId, text, status (`open`\|`resolved`), resolvedAt | Author creates; Manager resolves |
| `…/billJobs/{id}` (later) | photoPaths, status (`pending`\|`read`\|`failed`), draft | Gemini reading |
| `botMessages/{zaloMessageId}` | at | De-duplicates webhook retries; deleted after a day |

**Storage:**
- `houses/{h}/qr/…`: Manager writes, members read.
- `…/proofs/{choreEventId}/…`: deleted after 7 days.
- `…/receipts/{shareId}/…`: deleted 7 days after the bill settles.
- `…/bills/{billId}/…`: kept with the bill; these are the photos posted to the group.

**Value rules and invariants** (enforced in code and rules, tested):
1. Money is **integer VND**. Items sum to the bill total; shares sum exactly to the total.
2. Only the payee accepts a payment. Only the Manager publishes rules, resolves flags and suggestions, links Zalo accounts and changes settings.
3. A member reads and writes only their own house.
4. Share and task transitions are only those in §3, made by functions. Clients write directly only house settings, their own display name and push tokens, rules (Manager) and suggestions.
5. A chore's queue always contains exactly its active members, each once.
6. Proof photos older than 7 days do not exist.
7. A bot command acts only for a **linked** sender, and only with that member's permissions.

## 5. Operations

Each operation is one function in `functions/src/<domain>/`. Callables and the bot both call it, so a rule is enforced once.

| Operation | From | Effect |
|---|---|---|
| `createHouse`, `joinHouse` | app | House + member; one house per user |
| update settings, QR | app (Manager) | Direct write to the house doc; the rules validate the fields |
| `linkZalo(uid, zaloUserId)`, `unlinkZalo`, `updateMember(uid, nickname, mentionNames)`, `linkZaloGroup` | app (Manager) | Member Zalo fields + clears `zaloUnknown`; names unique across members; one group ↔ one house |
| `saveChore`, `deleteChore` | app (Manager) | Chore definition; queue kept consistent (invariant 5) |
| `markDone(chore, doer, photo?, absentIds?)` | app, bot | Event + queue rule + task status + score |
| `nudge(chore)` | app, bot | Notice to the front of the queue |
| `flag(event)` (callable `flagDone`), `resolveFlag(event, dismiss\|uphold)` | app, bot / app (Manager) | Flag; uphold reverts the queue from `queueBefore` and adds a missed mark |
| `undoLast(chore)` | app, bot (Manager) | Same revert, no missed mark |
| `saveBill(billId?, draft, confirmConflicts)` | app (Manager) | Creates, or edits via `reconcileShares`. Returns the conflicts without writing unless confirmed. New bills are posted to the group |
| `deleteBill(billId, confirmConflicts)` | app (Manager) | Same rule |
| `markPaid(receipt?)` | app, bot | Share → pending |
| `acceptPayment(memberId \| all)` | app, bot (payee) | Share → paid; settles the bill when all are paid |
| `suggestRule`, `resolveSuggestion` | app | Suggestions |
| `zaloWebhook` (HTTPS) | Zalo | Verify secret header → de-duplicate → group → house → sender → member (or the unknown reply) → parse → operation → reply |
| `runDaily` 08:00 | schedule | Creates due scheduled tasks; posts assignments; on-call "remind after N days"; everyone-kind reminder for yesterday's unmarked task |
| `checkDeadlines` hourly | schedule | Chores: overdue + missed marks. Bills: 09:00 reminder on deadline day; late marks + posts at the deadline |
| `cleanup` 03:00 | schedule | Old proof and receipt photos, resolved suggestions older than a day, scores older than 12 months, old `botMessages` |
| `runNow` | app (Manager) | Runs the daily and deadline jobs for the house on demand; the emulator never fires schedules |

## 6. Security

- **Firestore and Storage rules** enforce invariants 2–4: default deny, house-scoped, members read, and only the few direct client writes in invariant 4. Chores, tasks, events, scores, bills and shares are function-only. Uploads never overwrite. Tested in the emulator.
- **The webhook** accepts only requests carrying Zalo's `X-Bot-Api-Secret-Token` header that matches our secret. Anyone else calling the URL is rejected.
- **Zalo links are Manager-only end to end:**
  - Members' `zaloUserId` and `mentionNames` can only be written by the `linkZalo` callable, which checks the caller is the Manager.
  - The webhook trusts only the Zalo sender id it receives, never a name typed in the message, to decide who is acting.
  - Names in a command (`ok @Phong`) only *pick a target* for a payee or Manager command, and resolve only against Manager-set names.
- **Secrets** (Zalo token, webhook secret, Gemini key) live in `.env` locally and in Secret Manager when deployed, never in code.

## 7. Structure: who owns what

**Web app (`app/`, React + TypeScript + Vite, English only)**
- `src/features/{chores,bills,rules,house}`: screens and hooks per feature.
- `src/data/`: the **only** code that imports the Firebase SDK. It holds typed repositories and realtime subscriptions.
- `src/ui/`: tokens (palette, Be Vietnam Pro), shared components, `formatVnd`. Phone-width layout.
- Routes: `/` today view, `/c/:keyword`, `/b/:no`, `/r`, `/house`. The short paths are the bot's links.
- PWA: manifest plus a service worker for FCM web push (iOS 16.4+, installed to the Home Screen).

**Cloud Functions (`functions/`, TypeScript)**
- Pure, unit-tested modules with no I/O:
  - `splitter`: items with member ticks → shares.
  - `reconcile`: old shares + new shares → changes and conflicts.
  - `queue`: the queue rule, current turn, undo.
  - `schedule`: Vietnam-time dates, due checks.
  - `bot/parse`: message text → command.
- Domain operations (`house/`, `chores/`, `bills/`, `rules/`) hold the business rules and Firestore writes.
- `bot/`: the webhook. It identifies the sender, parses, calls an operation and replies. It **only receives** from Zalo.
- `notify/`: **the only module that sends** to Zalo or FCM. It formats the bill post and the replies.
- `access.ts`: caller checks shared by callables and the bot.
- `scripts/`: demo seed, and `bot-poll` for local development (§8).

**Rules (`firebase/`)**: Firestore and Storage rules, emulator config, rule tests.

## 8. Running it

- **Local:** the Firebase emulators. Zalo cannot reach a laptop, so `npm run bot:poll` long-polls Zalo's `getUpdates` and feeds each message to the same webhook handler. Bot replies go to the real test group.
- **Deployed:** one Firebase project on the owner's GCP billing account (course credit), with a budget alert. Hosting gives the free `*.web.app` address. `setWebhook` points Zalo at `zaloWebhook`. One deployment holds both the test or demo house and, later, the real house; the bot tells them apart by group id.

## 9. Deliberately avoided

- Handling money, or attaching consequences to missed marks.
- AI doing arithmetic: Gemini (later) only fills the draft form, and the Manager confirms every amount.
- A command menu or autocomplete: Zalo bots have none. Zalo's own @ list helps with names.
- Learning identities from display names: links come only from the Manager.
- A separate bot server or workflow tool: the bot is one Cloud Function next to the operations it calls.
- Hard-coding one house's chores, bill items or members.
- Direct Firebase calls from UI code.

## 10. Known external limits

- Zalo bot groups are "Beta". The test group works: the bot joins, posts text and photos unprompted, and receives mentions. Bots cannot fetch history, and receive only messages that mention them. A user can't send a photo with a caption that @mentions the bot, so photos never reach it.
- The free bot plan has an unpublished monthly message quota, and `sendPhoto` is limited to 2 MB by URL or 10 MB by upload. Payment wording might trip Zalo's content filter (error 423); not seen so far.
- iOS web push needs iOS 16.4+ and the app installed to the Home Screen.

## 11. Decisions

- [0001 PWA instead of native](adr/0001-pwa-instead-of-native.md) (Flutter part superseded by 0006)
- [0002 Firebase BaaS + Cloud Functions](adr/0002-firebase-baas-cloud-functions.md)
- [0003 n8n polling worker for bill reading](adr/0003-n8n-polling-worker-for-bill-reading.md) (superseded by 0007)
- [0004 AI reads numbers; split is plain code](adr/0004-ai-reads-numbers-split-is-code.md)
- [0005 The app never touches money](adr/0005-app-never-touches-money.md)
- [0006 React + TypeScript web app replaces Flutter Web](adr/0006-react-web-app-replaces-flutter.md)
- [0007 The Zalo bot is the main interface, served by Cloud Functions; n8n dropped](adr/0007-zalo-bot-in-cloud-functions.md)
