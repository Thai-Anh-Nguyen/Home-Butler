# 0006: React + TypeScript web app replaces Flutter Web

**Status:** accepted (supersedes the Flutter choice in [0001](0001-pwa-instead-of-native.md); the app stays a PWA)

**Context.** The Steps 0–5 Flutter Web app worked but felt wrong on iPhone:
- Flutter draws the whole page on a canvas, so the first load is heavy and text and scrolling don't feel native in Safari.
- Release builds restored a saved sign-in from production before switching to the emulators.

The product also changed shape. The Zalo bot is now the main interface ([0007](0007-zalo-bot-in-cloud-functions.md)), and the app is mostly opened from links inside Zalo's in-app browser, where a fast first load matters most. Native iOS (TestFlight) needs the US$99/year Apple Developer Program and a Mac, so it was rejected again.

**Decision.** Rebuild the client in React + TypeScript with Vite, as an installable PWA (manifest plus a service worker for FCM web push). Keep Firebase. The Flutter app in `app/` is replaced, not ported line by line.

**Alternatives rejected.**
- **Keep Flutter Web:** the problems above don't go away.
- **Native iOS through TestFlight:** cost, a Mac, and a 7-day limit for free sideloading.
- **Zalo Mini App:** no separate sign-in and it opens inside Zalo. But it ties the app to Zalo's platform and review, and it's untested for private use. Parked, not ruled out; React code would carry over.
- **Plain website without PWA:** loses Home Screen install and web push for a few lines of setup.

**Consequences.**
- HTML rendering: fast loads, native text and scrolling.
- One language (TypeScript) across client, functions and shared types.
- The Steps 0–5 screens are rebuilt.
- The path to a native app from the same code is gone; accepted.
