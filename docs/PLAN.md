# HomeButler Build Plan

Build in order. Each milestone ends in something that works and is verified before the next begins. Design lives in [architecture.md](architecture.md); this file is only the sequence.

**Review cycle:** Claude edits and leaves changes uncommitted, then stops at the end of each milestone, or sooner when a milestone is large, with a short summary of what changed. The owner reads the diff and commits.

**Local-first:** the Firebase emulators plus the real Zalo test group (via `bot:poll`). Deploying changes hosting, not the design.

**Done before this plan (Steps 0–5, Flutter):** scaffold, security rules, house and invites, chore rotation, chore completion, manual bills. M2 reworks the backend parts, and M4 replaces the Flutter app.

## Prerequisites

| Needed | Gate for | Status |
|---|---|---|
| Node 20+, Firebase CLI (pinned), Docker | M2 | ✅ |
| Zalo bot token + test group id in `.env` | M3 | ✅ |
| Firebase project on the GCP billing account (course credit) | M5 | owner creates; Claude guides |
| An iPhone on iOS 16.4+ | M5 (push) | ✅ |
| Gemini API key from the same GCP project | M6 | later |
| Real bill photos in `docs/Bill example/` (git-ignored) | M6 | ✅ |

## Milestones

### M1. Architecture and plan ✅ when committed
New `architecture.md`, ADRs 0006–0007, this plan, and CLAUDE.md.

### M2. Backend rework ✅ (M2a and M2b)
- Pure modules with unit tests:
  - `splitter`: per-item member ticks.
  - `reconcile`: every row of the edit table.
  - `queue`: replaces the cursor and make-up-turn logic.
  - `schedule`.
- The new data model, plus Firestore and Storage rules with tests: Zalo fields Manager-only, the new share transitions, rules and suggestions.
- Domain operations and callables (§5), including the `saveBill` conflict flow, `checkDeadlines` and `cleanup`.
- `n8n/` removed. The demo seed rewritten for the new model.
- Possibly split into M2a (pure modules + data model + rules) and M2b (operations), so each diff stays reviewable.

**Done when:** all unit and rule tests pass. A REST/e2e script against the emulators walks a bill through create → paid → edit with a conflict → settle, and an on-call chore through done → flag → uphold.

### M3. Zalo bot
- `bot/parse` with unit tests.
- `zaloWebhook`: secret check, de-duplication, house and sender lookup, the unknown-sender reply, commands → operations.
- `notify` sends Zalo text and photos and formats the bill post.
- `bot:poll` for local use.
- Linking via `linkZalo` (temporarily seeded until the app screen exists).

**Done when:** in the test group, `trash done`, `trash full`, `turns`, `flag`, `undo`, `paid`, `ok <name>`, `ok all`, `bill` and `help` all work against the emulators, and a new bill posts with photos, QR, amounts, deadline and link.

### M4. React app
- Scaffold `app/` (Vite + React + TS, PWA manifest) replacing Flutter.
- `src/data`, `src/ui` tokens.
- Screens:
  - Today
  - Chores (setup, done/unticking, flags)
  - Bills (create/edit with ticks and the conflict pop-up, share list, accept, receipts)
  - Rules (list, suggestions, resolve)
  - House (members, nicknames, link Zalo accounts, settings, QR, invite)
  - Scoreboard
- Short routes `/b/:no`, `/c/:keyword`, `/r`.
- Phone dev loop over Wi-Fi.

**Done when:** every bot action has its app equivalent, and the phone loop works on your iPhone.

### M5. Deploy
- Real Firebase project on the GCP credit, with a budget alert.
- Deploy rules, functions and hosting. Secrets in Secret Manager.
- `setWebhook`. FCM web push installed to the iPhone Home Screen.

**Done when:** the test group runs on the deployed app and an iPhone receives a deadline push. **If push can't be made reliable on iOS, say so and re-decide.**

### M6. Gemini bill reading
Bill photos → `billJobs` → a function calls Gemini → a draft fills the same form → the Manager confirms. The prompt is built from `docs/Bill example/`. If a reading fails, manual entry continues.

**Done when:** the example bills read correctly or fall back cleanly.

### M7. Vietnamese bot
Vietnamese bot messages, with Vietnamese command aliases (`xong`, `đã ck`), documented beside the English list.

### M8. Admin dashboard
A hidden admin page in the app for the owner: functions' logs and errors, every bot message in and out, and job runs. The way to observe the app while testing and demoing.

**Done when:** a bot command and a job run can be followed end to end from the dashboard.

### M9. Demo and real house
- Demo house seed (fake Manager and members, for the professor), linked to the test group.
- The owner's real house linked to the real group.

## Backlog (not scheduled)
- A housemate posting their own expense (the payee field is ready).
- Busy-week skip.
- Avatar and password settings.
- Zalo Mini App.

## Working rules for each milestone
- Read `architecture.md` first. If the work needs a design change, raise it, then update the doc (and an ADR when warranted) in the same change.
- Tests listed in `CLAUDE.md` are required; no extras unless asked.
- Never commit; stop for review at the end of each milestone.
