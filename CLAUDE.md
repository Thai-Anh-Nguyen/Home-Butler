# HomeButler

Chore and bill butler for one student house that lives in a Zalo group. The **Zalo bot is the main interface** (`@Bot butler trash done`, `paid`); the web app is the dashboard behind it. **The app never handles money.**

## Read first
- `docs/architecture.md`: the design (data model, operations, module ownership, invariants). Read before changing structure.
- `docs/adr/`: why the expensive/surprising decisions were made. Append-only: supersede, don't edit.
- `docs/PLAN.md`: the ordered milestones (M1–M9). Work one at a time; verify before moving on.
- `Doc/` (if present) is git-ignored course material. Don't read it for design; `docs/` is authoritative.

If a change contradicts the architecture, stop and raise it. Design decisions are the user's; update `docs/architecture.md` (and add an ADR if the decision is expensive to reverse or surprising) in the same change.

## Stack
- `app/`: web app (PWA, iPhone Home Screen), English only. **Being replaced:** the current Flutter app is the old Steps 0–5 version; M4 rebuilds it in React + TypeScript + Vite (`src/features/{chores,bills,rules,house}`, `src/data`, `src/ui`). See ADR 0006.
- `functions/`: Firebase Cloud Functions in TypeScript: domain operations, callables, schedules, and the Zalo bot webhook (`bot/`).
- `firebase/`: Firestore + Storage security rules, emulator config, rule tests.

## Rules that must hold
- Only the app's data layer (`src/data/`; `lib/data/` in the old Flutter app) imports the Firebase SDK. UI never calls Firebase directly.
- Only `notify` in `functions/` **sends** to FCM or Zalo (wording in `notify/messages.ts`); only `bot/` **receives** from Zalo.
- The app and the bot call the same domain operations; business rules live there, never in the webhook, callables or UI.
- Money is **integer VND**. Each item splits equally among its ticked members; the remainder goes to the payee if ticked, else the first ticked member; shares sum exactly to the bill total.
- AI reads numbers only. Splitting is the pure `splitter`, bill edits go through the pure `reconcile`; the Manager confirms every amount.
- Chores, bill items, members and defaults are data or settings, not code. Don't hard-code one house's setup.
- Proof photos are deleted after 7 days; receipts 7 days after the bill settles.
- Only the Manager (payee, for payments) accepts payments, publishes rules, resolves flags and links Zalo accounts. The bot acts only for linked senders, identified by Zalo user id, never by a typed name. Members touch only their own house (enforced in security rules).

## Testing
- Unit tests: `splitter`, `reconcile` (every row of the edit table), `queue`, `schedule`, `bot/parse`.
- Security rules tested in the Firebase emulator.
- No other automated tests unless asked.

## Commands
Firebase CLI is a pinned dev dependency (`npx firebase …`), not global. Local project id: `demo-homebutler` (emulator-only, no real Firebase needed).
- Setup: `npm install` in root, `functions/`, and `firebase/tests/` (run inside each dir; `--prefix` installs hit the npm crash below)
- Emulators: `npm run emulators` (builds functions first). UI http://127.0.0.1:4000 · Auth 9099 · Firestore 8080 · Storage 9199 · Functions 5001. `emulators:save` / `emulators:load` keep local data in `firebase/emulator-data/` (git-ignored).
- Demo data: with emulators running, `npm run seed:demo` **wipes** the emulator's Auth and Firestore, then builds a demo house through the real operations: Thai Anh (Manager), Nhat, Phong, Toi; trash (on-call), mop (weekly rotation), deep clean (monthly, everyone) with three weeks of history and an open flag; a settled bill and an open one where Toi is late; three rules and two suggestions. Accounts in `firebase/dev-users.json`; links the house to `ZALO_GROUP_ID` from `.env` if set. After re-seeding, sign out in the app: old sign-ins point at deleted accounts. The emulator never fires schedules: the Manager's `runNow` runs the daily and deadline jobs.
- End-to-end check: after `seed:demo`, `node functions/scripts/e2e.mjs` calls the real callables as the demo users (bills: post → paid → edit with conflicts → settle, delete, two open bills; chores: cover, flag → uphold, undo; Zalo linking; permissions). One line per check.
- Functions: `cd functions && npm run build` / `npm test` (vitest) / `npm run typecheck`
- Security rules tests: with emulators running, `cd firebase/tests && npm test`; otherwise `npm run test:rules` from root (starts its own emulators). Any rule change needs a test.
- Zalo bot: `ZALO_BOT_TOKEN`, `ZALO_GROUP_ID` (the test group) and `ZALO_WEBHOOK_SECRET` live in `.env`; `npm run emulators` copies the Zalo ones into `functions/.secret.local` (git-ignored) for `defineSecret`. API base `https://bot-api.zaloplatforms.com/bot<token>/<method>`. Locally, run `npm run bot:poll` (emulators running, after `seed:demo`): it long-polls `getUpdates` into the same handler as the deployed `zaloWebhook` and replies in the real group. `npm run zalo:link` lists senders waiting to be linked; `npm run zalo:link -- <uid> <n>` links one as the Manager (until the app screen exists). To test alone, `npm run bot:as -- nhat "flag trash"` sends a fake message as that member through the same handler; the group sees a `🧪 Nhat: …` line, then the bot's reply. Unlinked members get a fake `test-<uid>` Zalo id. Chores until the app screen exists: `npm run chore -- list | add | remove | daily | deadlines` (usage at the top of `functions/scripts/chore.mjs`); `daily`/`deadlines` run the scheduled jobs now. Without a token, bot messages are only logged.
- Old Flutter app (until M4): `cd app && flutter run -d chrome` (or `-d web-server --web-port 8081`) / `flutter test` / `flutter analyze`. Flutter SDK is at `~/development/flutter/bin` (add to PATH). Talks to the emulators by default; `--dart-define=USE_EMULATORS=false` for a real project.

## Gotchas
- The bot only receives messages that @mention it. Tags of other people arrive as plain text (no account id). It can't fetch history. Bot messages count toward a monthly quota: keep replies to one line.
- Old Flutter app only (until M4): use a **debug** run (`flutter run`). A release build (`flutter build web`) restores a saved sign-in from production Auth before it can switch to the emulator, so it breaks on reload while signed in. FlutterFire only re-applies the emulator early in debug mode.
- The emulator banner is hidden by CSS in `web/index.html` (`.firebase-emulator-warning`); the FlutterFire plugin has no `disableWarnings` option.
- `flutter run -d web-server` serves only one browser client; a second tab hangs on load. For multi-user checks, `flutter build web` and serve `app/build/web` statically, using `127.0.0.1` and `localhost` as two origins (separate sign-ins). Emulator test accounts: `firebase/dev-users.json`.
- Flutter 3.50+: Material is the `material_ui` package. Import `package:material_ui/material_ui.dart`, not `package:flutter/material.dart`.
- `functions/.npmrc` sets `legacy-peer-deps`; npm 10 crashes on vite's optional peer chain without it. Vitest is pinned to 4.x for the same reason.
- `.env` is git-ignored; copy `.env.example`.
- `docs/Bill example/` is git-ignored: real bills and QR with personal data. Never commit or send it anywhere except the test group and (M6) Gemini.

## Working style
- **Never commit.** Leave changes in the working tree; the owner reads the diff and commits. Stop at the end of each milestone (or a reviewable chunk) with a short summary of what changed.
- Keep docs short and current; update them with the code.
- Don't commit secrets (Firebase config for prod, Gemini key, Zalo token): use env/secret manager.
