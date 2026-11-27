# HomeButler Build Plan

Build in order. Each step ends in something that works and is verified before the next begins. Anything that slips is cut from the bottom of the order, never from the top. Design lives in [architecture.md](architecture.md); this file is only the sequence.

**Local-first:** everything runs on the developer machine. Firebase Emulator Suite (Auth, Firestore, Storage, Functions) and n8n in Docker. Moving to the Google Cloud server later changes hosting only, not the design (n8n pulls from Firestore, so it runs anywhere).

## Prerequisites (owner sets up; each is a gate for the step that needs it)

| Needed | Gate for | How it's used |
|---|---|---|
| Flutter SDK, Node 20+, Firebase CLI, Docker | Step 0 | Build, emulators, n8n |
| Firebase project (pay-as-you-go not needed until deploy) | Step 11 | Real Auth, push, hosting |
| Gemini API key | Step 8 | Bill reading in n8n |
| Zalo bot + token + group | Step 9 | `notify` posts |
| 3+ real bill screenshots | Step 8 | Reading accuracy check |
| An iPhone on iOS 16.4+ | Step 6 | Web push check |

Keys live in `.env` (git-ignored), never in code.

## Steps

### 0. Scaffold
Repo layout (`app/`, `functions/`, `firebase/`, `n8n/`), `firebase.json` with emulators, `docker-compose.yml` for n8n, `.env.example`, lint/format. Fill the Commands section of `CLAUDE.md`.
**Done when:** `flutter run -d chrome`, `firebase emulators:start`, and `docker compose up n8n` all start cleanly.

### 1. Data model and security rules
Firestore collections per architecture §3, security rules for invariants 3–4 (house-scoped access, Manager-only actions), emulator rule tests.
**Done when:** rule tests pass, including a member denied access to another house and a non-Manager denied Accept/publish.

### 2. House and members
Sign-in, create house, invite link, join, Manager role. Flutter shell with the four feature folders and the `lib/data` repository layer.
**Done when:** two emulator users can create and join one house and see each other.

### 3. Chores: rotation and templates
Pure `rotation` function with unit tests (rotation order, busy-week skip, make-up turn). Chore template setup screen. `runDaily` creates ChoreTasks.
**Done when:** rotation tests pass and `runDaily` against the emulator assigns the right member.

### 4. Chores: completion, proof, overdue
Done + photo upload, report-missed, `checkOverdue`, `cleanupPhotos`, monthly record screen. Notifications stubbed in `notify` (logs only).
**Done when:** a task can go todo → done, todo → overdue, and done → reported, and old photos are removed.

### 5. Bills: manual entry and split
Bill entry screen, pure `splitter` with unit tests (equal, per-person, indivisible remainder to Manager, shares sum to total), `confirmBill` callable, who-owes-what view, Manager QR upload and display, Paid / Accept, `onShareUpdated`.
**Done when:** a bill typed in by hand produces correct shares and a share goes unpaid → pending → paid.

> After step 5 the app does its whole job with no external service. Everything below adds integrations.

### 6. Push notifications
FCM web push through `notify`, token registration, service worker, PWA manifest. Test installed to an iPhone Home Screen.
**Done when:** an overdue chore and a "bills ready" event push to an iPhone. **If push can't be made reliable on iOS, say so and re-decide before continuing.**

### 7. Rules
Rules list, suggest, Manager publish. Small; cut here first if needed (see below).
**Done when:** a suggested rule appears for the Manager and a published one for everyone.

### 8. Bill reading (n8n + Gemini)
Bill cropper in the app, `BillJob` queue, n8n workflow polling Firestore, Gemini `extractAmounts`, failed → manual entry fallback. Check against the real screenshots; the Manager confirms every number regardless.
**Done when:** the real bills read correctly or fail cleanly into manual entry. **If accuracy is poor, keep manual entry as the main path.**

### 9. Zalo posting
Zalo Bot in `notify`; post overdue, reported, bills ready, settled. Falls back to push only if group posting isn't possible.
**Done when:** the house group receives an overdue post.

### 10. Busy-week swap
UI to mark a busy week; rotation already supports it.
**Done when:** a busy member is skipped and later owes a make-up turn.

### 11. Deploy and polish
Real Firebase project, deploy rules, functions, hosting; n8n moved to the Google Cloud server; budget alert; empty/error states, copy, install-to-Home-Screen flow; run it in the real house.
**Done when:** all housemates can install it and use chores and one real bill end to end.

## Cut order (if time runs out, drop from the bottom)

1. Busy-week swap (10)
2. Rules (7)
3. Zalo posting (9), leaving push only
4. AI reading (8), leaving manual amount entry

Steps 0–6 and 11 are the core and are not cut.

## Working rules for each step
- Read `architecture.md` first; if a step needs a design change, update it and add an ADR when warranted.
- Tests listed in `CLAUDE.md` are required; no extras unless asked.
- One step per commit series; don't start the next with the current one unverified.
