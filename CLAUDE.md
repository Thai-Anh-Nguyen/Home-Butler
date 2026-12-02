# HomeButler

Chore and bill butler for student houses: rotates chores with photo proof, nudges via push and the house Zalo group, and splits bills read from screenshots. **The app never handles money.**

## Read first
- `docs/architecture.md`: the design (data model, operations, module ownership, invariants). Read before changing structure.
- `docs/adr/`: why the expensive/surprising decisions were made. Append-only: supersede, don't edit.
- `docs/PLAN.md`: the ordered build steps. Work one step at a time; verify before moving on.
- `Doc/` (if present) is git-ignored course material. Don't read it for design; `docs/` is authoritative.

If a change contradicts the architecture, stop and raise it. Design decisions are the user's; update `docs/architecture.md` (and add an ADR if the decision is expensive to reverse or surprising) in the same change.

## Stack
- `app/`: Flutter Web PWA (iPhone Home Screen), English only, Riverpod, feature-first (`lib/features/{chores,bills,rules,house}`).
- `functions/`: Firebase Cloud Functions in TypeScript.
- `firebase/`: Firestore + Storage security rules, emulator config.
- `n8n/`: exported bill-reader workflow JSON.

## Rules that must hold
- Only `lib/data/` repositories import the Firebase SDK. UI never calls Firebase directly.
- Only the `notify` module in `functions/` talks to FCM or Zalo.
- Money is **integer VND**. Equal-split remainder goes to the Manager; shares sum exactly to the bill total.
- AI reads numbers only. Splitting is the pure `splitter` function; the Manager confirms every amount.
- Chores and bill types are data, not code. Don't hard-code one house's setup.
- Crop bill images to the amounts before upload. Proof photos are deleted after 7 days.
- Only the Manager accepts payments or publishes rules; members touch only their own house (enforced in security rules).

## Testing
- Unit tests: `splitter` and `rotation` (busy-week skip, make-up turn).
- Security rules tested in the Firebase emulator.
- No other automated tests unless asked.

## Commands
Firebase CLI is a pinned dev dependency (`npx firebase …`), not global. Local project id: `demo-homebutler` (emulator-only, no real Firebase needed).
- Setup: `npm install` in root, `functions/`, and `firebase/tests/` (run inside each dir; `--prefix` installs hit the npm crash below)
- Emulators: `npm run emulators` (builds functions first). UI http://127.0.0.1:4000 · Auth 9099 · Firestore 8080 · Storage 9199 · Functions 5001. `emulators:save` / `emulators:load` keep local data in `firebase/emulator-data/` (git-ignored).
- Demo data: with emulators running, `npm run seed:demo` **wipes** the emulator's Auth and Firestore, then seeds Thai Anh (Manager), Nhat, Phong, Toi, three chores with two weeks of history, and a settled October bill (accounts in `firebase/dev-users.json`). After re-seeding, sign out in the app: old sign-ins point at deleted accounts. The emulator never fires schedules: the Manager's "Run now" on the Chores tab runs assignment and overdue checks.
- Functions: `cd functions && npm run build` / `npm test` (vitest) / `npm run typecheck`
- Security rules tests: with emulators running, `cd firebase/tests && npm test`; otherwise `npm run test:rules` from root (starts its own emulators). Any rule change needs a test.
- n8n: `docker compose -f n8n/docker-compose.yml --env-file .env up -d` → http://127.0.0.1:5678 (reaches emulators via `host.docker.internal`)
- App: `cd app && flutter run -d chrome` (or `-d web-server --web-port 8081`) / `flutter test` / `flutter analyze`. Flutter SDK is at `~/development/flutter/bin` (add to PATH). Talks to the emulators by default; `--dart-define=USE_EMULATORS=false` for a real project.

## Gotchas
- Demo and manual testing against the emulators: use a **debug** run (`flutter run`). A release build (`flutter build web`) restores a saved sign-in from production Auth before it can switch to the emulator, so it breaks on reload while signed in. FlutterFire only re-applies the emulator early in debug mode.
- The emulator banner is hidden by CSS in `web/index.html` (`.firebase-emulator-warning`); the FlutterFire plugin has no `disableWarnings` option.
- `flutter run -d web-server` serves only one browser client; a second tab hangs on load. For multi-user checks, `flutter build web` and serve `app/build/web` statically, using `127.0.0.1` and `localhost` as two origins (separate sign-ins). Emulator test accounts: `firebase/dev-users.json`.
- Flutter 3.50+: Material is the `material_ui` package. Import `package:material_ui/material_ui.dart`, not `package:flutter/material.dart`.
- `functions/.npmrc` sets `legacy-peer-deps`; npm 10 crashes on vite's optional peer chain without it. Vitest is pinned to 4.x for the same reason.
- `.env` is git-ignored; copy `.env.example`. The n8n encryption key in it must not change once n8n has stored credentials.

## Working style
- Keep docs short and current; update them with the code.
- Don't commit secrets (Firebase config for prod, Gemini key, Zalo token): use env/secret manager.
