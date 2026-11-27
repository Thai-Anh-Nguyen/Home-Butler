# 0002: Firebase (Auth, Firestore, Storage, Functions) as the backend

**Status:** accepted

**Context.** One developer, tiny load (4 users, ~15 photos and 6–8 bills a month). Needs realtime updates, scheduled jobs, auth, file storage, push.

**Decision.** Use Firebase: Auth, Firestore, Storage, Cloud Messaging, and TypeScript Cloud Functions for business rules and schedules. Security rules enforce house-level access and Manager-only actions.

**Alternatives rejected.**
- Custom server + database: more to build and host alone.
- Supabase: workable, but Firebase has first-class Flutter and FCM web push support.

**Consequences.** Fast to build, realtime for free, usage stays inside the free quota. Storage and Functions need the pay-as-you-go plan (billing via the course Google Cloud account; set a US$1 budget alert). Firestore's data model and security rules are lock-in; costs grow per house if the app opens to many houses later.
