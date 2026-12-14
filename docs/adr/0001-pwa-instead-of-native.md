# 0001: Ship as a Flutter Web PWA, not a native app

**Status:** accepted; the Flutter choice is superseded by [0006](0006-react-web-app-replaces-flutter.md) (still a PWA)

**Context.** Four housemates on iPhones. A native iOS build needs a US$99/year developer account; the target cost is US$0. iOS supports web push for apps installed to the Home Screen (iOS 16.4+).

**Decision.** Build in Flutter, ship as a web app installed to the iPhone Home Screen. English only.

**Alternatives rejected.**
- Native iOS app: US$99/year plus review friction.
- Plain mobile website without install: no push notifications.
- Non-Flutter web stack: gives up a later path to native from the same code.

**Consequences.** Free, instantly updatable, one codebase that can become native later. In exchange: web-push reliability on iOS is a risk, camera/photo access goes through the browser, and Flutter Web has a larger bundle and fewer native affordances.
