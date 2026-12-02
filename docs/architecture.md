# HomeButler Architecture

HomeButler is a chore and bill "butler" for student houses. It rotates chores, checks them off with photo proof, nudges people (in-app, push, and the house Zalo group), and turns bill screenshots into a per-person split. **It never moves money.** Housemates pay the Manager with their own bank app; HomeButler only shows the Manager's QR image and tracks Paid / Accept.

This file is the map: what the parts are, what each owns, and why. Read it before changing structure. Decisions that were expensive or surprising live in [`adr/`](adr/). The build order is in [PLAN.md](PLAN.md).

## 1. Scope

- **Actors:** Housemate; Manager (a Housemate who also manages house, rules, chores, bills, payments).
- **Sign-in:** email and password (Firebase Auth). Chosen over Google sign-in because OAuth redirects are unreliable inside an iOS Home Screen web app.
- **Invites:** the Manager shares a link `https://<app>/?invite=CODE` (8 characters, no look-alike letters); the app prefills the code for `joinHouse`.
- **In:** create/join house, rules (Manager publishes, anyone suggests), chore templates + rotation + busy-week swap, photo proof, report-missed, reminders/overdue alerts, monthly record, bill screenshot → amounts → split → who owes what, Paid/Accept, Manager QR.
- **Out:** any handling of money; fines or penalties; personal chores; booking cleaners; rule voting; Android; Vietnamese UI; public multi-house release.
- The design must not assume one house's specific chores or bills: chores and bill types are data, not code.

## 2. Style

Layered client–server with a serverless backend (Firebase BaaS) and event-driven functions. One external worker (n8n) for bill reading.

```mermaid
flowchart TB
  subgraph Client["Presentation: Flutter Web PWA (iPhone Home Screen)"]
    UI["features: chores / bills / rules / house"]
    REPO["repositories (only place that touches Firebase SDK)"]
    UI --> REPO
  end
  subgraph Firebase["Backend: Firebase"]
    AUTH[Auth]
    FS[(Firestore)]
    ST[(Storage)]
    FCM[Cloud Messaging]
    FN["Cloud Functions (TypeScript)"]
  end
  subgraph Worker["Worker + external"]
    N8N["n8n bill reader (Google Cloud VM)"]
    GEM[Gemini API]
    ZALO[Zalo Bot]
  end
  REPO --> AUTH & FS & ST
  REPO -- "callable: confirmBill" --> FN
  FN <--> FS
  FN --> NOTIFY["notify module"]
  NOTIFY --> FCM & ZALO
  N8N -- "poll BillJobs, write amounts" --> FS
  N8N --> ST
  N8N --> GEM
  FCM -. push .-> Client
```

## 3. Data model

Entities (Firestore, everything scoped under a house; ids are opaque):

| Entity | Key fields | Notes |
|---|---|---|
| **House** | name, zaloGroupId, managerId, inviteCode, qrImageUrl | Only stored payment data is the Manager's QR image (`houses/{id}/qr/…` in Storage) |
| **Member** | uid, displayName, role (`manager`\|`member`), fcmTokens | Belongs to exactly one house |
| **User** (`users/{uid}`) | houseId | Index enforcing one house per user; readable only by that user, written only by `createHouse`/`joinHouse` |
| **Rule** | text, status (`suggested`\|`published`), authorId | Manager publishes |
| **ChoreTemplate** | name, schedule (`weekly` on ISO weekdays \| `monthly` on day 1–28), rotation (uids in order), cursor, owed (make-up turns by uid), dueHour (22) | Data, not code. Manager edits name/schedule/rotation; cursor and owed belong to `runDaily` |
| **BusyWeek** | memberId, week | Rotation skips this member; they owe a make-up turn |
| **ChoreTask** | templateId, assigneeId, due, status (`todo`\|`done`\|`overdue`\|`reported`), photoUrl, completedAt, reportedBy, reportPhotoUrl | Proof photo deleted after 7 days |
| **Bill** | month (YYYY-MM), items[], total, status (`open`\|`settled`), createdBy | Created only by `confirmBill`; settled by `onShareUpdated` |
| **BillItem** | type (rent, electricity, water, building fee, wifi, furniture, parking…), amount, split (`equal`\|`perPerson(memberId)`) | |
| **Share** (`{billId}_{uid}`) | billId, month, memberId, amount, lines[] (label, amount), status (`unpaid`\|`pending`\|`paid`), paidAt, acceptedAt | `pending` = housemate tapped Paid. The Manager's own share is created `paid` |
| **BillJob** | imagePath, status (`pending`\|`read`\|`failed`), items, total | The queue n8n polls |

**Paths.** Firestore: `houses/{houseId}` with subcollections `members/{uid}`, `rules`, `choreTemplates`, `busyWeeks`, `choreTasks`, `bills`, `shares`, `billJobs`. Storage mirrors it: `houses/{houseId}/proofs/{taskId}/…`, `…/bills/{jobId}/…`, `…/qr/…`. The monthly record is a query over `choreTasks`, not a stored collection.

**Allowed transitions (client side; everything else is Admin SDK).**
- ChoreTask: assignee `todo|overdue → done` with photo; another member `done → reported` with photo. Creation and `→ overdue` are functions only.
- Share: owner `unpaid → pending`; Manager `pending → paid`. Bills and Shares are created only by `confirmBill`.
- BillJob: Manager creates it `pending` with only the image path; only the worker writes results.

**Value rules**
- Money is **integer VND**. No floats, no decimals.
- Equal split of an indivisible amount: the remainder đồng go to the Manager.

**Invariants** (enforced in code, tested)
1. Bill items sum to the bill total.
2. A Bill's Shares sum exactly to the Bill total.
3. Only the Manager can Accept a payment or publish a rule.
4. A member can only read/write data in their own house.
5. A Share moves `unpaid → pending → paid` only; only the Share's owner sets `pending`.
6. Proof photos older than 7 days do not exist.

## 4. Operations

| Operation | Caller | Effect |
|---|---|---|
| `createHouse` / `joinHouse(inviteCode)` (callables) | Manager / Housemate | House + Member docs; enforces one house per member |
| publish / suggest rule | Manager / Housemate | Rule status |
| set up chores & rotation | Manager | ChoreTemplates |
| mark busy week / swap | Housemate | BusyWeek |
| completeChore(photo) | Housemate | ChoreTask → `done` |
| reportMissed(taskId, photo) | Housemate | ChoreTask → `reported`, `onTaskReported` |
| uploadBill(screenshot, billType) | Manager | Cropped image in Storage + BillJob `pending` |
| enterAmounts (fallback) | Manager | Replaces a failed/wrong reading |
| `confirmBill` (callable) | Manager | Validates, splits, saves Bill + Shares, notifies |
| markPaid / accept | Housemate / Manager | Share status |
| `runDaily` 08:00 (Asia/Ho_Chi_Minh) | Scheduler | For each due template: pick assignee (`rotation`), create ChoreTask `{templateId}_{date}` (idempotent), remind |
| `runChoresNow` (callable) | Manager | `runDaily` + `checkOverdue` for their house, on demand (mid-day setup; the emulator never fires schedules). Idempotent |
| `checkOverdue` hourly | Scheduler | `todo` past `due` → `overdue` (in a transaction, so a late "done" wins), notify assignee + group |
| `cleanupPhotos` 03:00 | Scheduler | Delete proof/report photos of tasks older than 7 days, clear their URLs |
| `onTaskReported`, `onShareUpdated` | Firestore trigger | Event notifications ("all bills settled") |

## 5. Structure: who owns what

**Client (`app/`, Flutter Web, English only)**
- `lib/features/{chores,bills,rules,house}`: screens + Riverpod providers per feature.
- `lib/data/`: repositories, the **only** code that imports Firebase SDK. Screens never call Firebase directly.
- `lib/ui/`: theme (palette, Be Vietnam Pro) and shared widgets (`PhoneColumn` keeps every screen at phone width, empty states, avatars, status pills, `formatVnd`). No Firebase.
- `lib/features/bills/cropper` (PLAN step 8): crops a bill to the amounts (hides name/address) *before* upload. Until then the Manager types amounts.
- Reads via realtime Firestore listeners; writes go through repositories; anything with business rules goes through a Cloud Function.

**Cloud Functions (`functions/`, TypeScript)**
- `splitter`: pure function (items + rule + members → shares). No I/O. Unit tested. Used by `confirmBill`.
- `rotation`: pure functions: `pickAssignee` (busy members are skipped and owe a make-up turn, which they take first once free) and Vietnam-time date/schedule helpers. Unit tested.
- `chores/`: `assignDueChores`, `markOverdue`, `cleanupHousePhotos` (shared by the schedules and `runChoresNow`), and the `onTaskReported` trigger.
- `bills/`: `confirmBill` (validates, calls `splitter`, writes Bill + Shares in one batch) and the `onShareUpdated` trigger (tells the Manager about a payment; settles the bill when every share is paid).
- `access.ts`: `requireHouse` / `requireManager` for callables.
- `scheduled/`: `runDaily`, `checkOverdue`, `cleanupPhotos`.
- `triggers/`: `onTaskReported`, `onShareUpdated`.
- `notify/`: **the only module that knows about FCM and Zalo.** Every function calls `notify`. Cutting Zalo, if ever needed, is a change inside this module only.

**Firestore/Storage rules (`firebase/`)**: enforce invariants 3–5 and the transitions in §3. Default deny. Tested in the emulator (`firebase/tests/`); Storage rules read Firestore membership.

**n8n worker (`n8n/`, workflow export as JSON)**: poll `BillJobs` where `status = pending` every minute → download image → Gemini `extractAmounts` → write `{items,total,status=read}` or `status=failed`. It reads numbers only; it never splits, never confirms. Runs on a Google Cloud VM (a laptop works the same since it pulls).

## 6. Key flows

### Monthly bill split
```mermaid
sequenceDiagram
  actor M as Manager
  participant App
  participant FS as Firestore/Storage
  participant N as n8n
  participant G as Gemini
  participant F as confirmBill
  actor H as Housemate
  M->>App: uploadBill(screenshot)
  App->>App: crop to amounts
  App->>FS: save image + BillJob(pending)
  N->>FS: poll pending, download
  N->>G: extractAmounts
  alt read
    N->>FS: BillJob(read, items, total)
    FS-->>App: realtime
  else failed
    N->>FS: BillJob(failed)
    App-->>M: "type the amounts"
  end
  M->>App: confirm amounts + split rule
  App->>F: confirmBill
  F->>F: items sum to total? split (pure code)
  F->>FS: Bill + Shares(unpaid)
  F->>F: notify("bills ready")
  H->>App: view share + Manager QR, pays in own bank app
  H->>App: markPaid → Share(pending)
  M->>App: accept → Share(paid)
  FS->>F: onShareUpdated (all paid) → notify("settled")
```

### Chore assign → complete → overdue
`runDaily` picks the next member (skipping busy ones, who owe a make-up turn), creates a ChoreTask due 22:00, and reminds the assignee. The assignee taps Done and uploads a photo. Another housemate may `reportMissed` with a photo, which triggers a group post. If the due time passes with status `todo`, `checkOverdue` marks it `overdue`, adds it to the monthly record, and posts to Zalo and push. `cleanupPhotos` runs daily.

## 7. Deliberately avoided

- Handling money, fines, or penalties (housemates rejected them; adoption depends on visibility, not punishment).
- AI doing arithmetic: it only reads numbers; the Manager confirms every figure.
- Storing the full bill image details: crop first, because the free Gemini tier may train on uploads.
- Hard-coding one house's chores or bill types.
- Direct Firebase calls from UI code.

## 8. Known external limits

- Zalo Bot group posting is limited/beta. If it fails, `notify` degrades to push only (or DMs).
- iOS web push needs iOS 16.4+ and the app installed to the Home Screen.
- Free tiers (Gemini, Firebase) change; usage is tiny, budget alert is set.

## 9. Decisions

- [0001 PWA instead of native](adr/0001-pwa-instead-of-native.md)
- [0002 Firebase BaaS + Cloud Functions](adr/0002-firebase-baas-cloud-functions.md)
- [0003 n8n polling worker for bill reading](adr/0003-n8n-polling-worker-for-bill-reading.md)
- [0004 AI reads numbers; split is plain code](adr/0004-ai-reads-numbers-split-is-code.md)
- [0005 The app never touches money](adr/0005-app-never-touches-money.md)
