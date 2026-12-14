# 0007: The Zalo bot is the main interface, served by Cloud Functions; n8n dropped

**Status:** accepted (supersedes [0003](0003-n8n-polling-worker-for-bill-reading.md))

**Context.** The house already does everything in its Zalo group. Housemates won't open an app or take a photo after taking out the trash, and unpaid bills are forgotten until someone chases them. The tool has to live where the conversation is.

Tested on 2026-12-12 against a real test group:
- The Zalo Bot Platform bot joins the group and posts text and photos unprompted.
- It receives only messages that @mention it, with the sender's Zalo id and display name.
- @mentions of other people arrive as plain text, with no id.

n8n was not a course requirement. It existed to run the bill-reading worker.

**Decision.**
- The bot is the primary interface: short commands (`@Bot butler trash done`, `paid`, `ok all`) and group posts for bills, reminders and deadline misses. The web app is the dashboard behind it.
- The bot is an HTTPS Cloud Function (`zaloWebhook`). It calls the same domain operations as the app's callables. Sending to Zalo stays inside `notify`.
- Local development long-polls `getUpdates` into the same handler.
- n8n is removed. Gemini bill reading (later) runs in a Cloud Function on the Firebase project's GCP billing account, using the paid API tier, which does not train on inputs.
- Senders are identified only by their Zalo id, linked to members by the Manager.

**Alternatives rejected.**
- **n8n for the bot and the reading:** a second runtime and language to deploy and secure, for logic that sits beside Firestore anyway.
- **A separate bot server on the GCP VM:** more to run, and the business rules would end up duplicated or behind an internal API.
- **Unofficial personal-account automation (zca-js):** real @mentions and full history, but Zalo can lock or ban the account.
- **App-only with push:** doesn't meet people where they talk.

**Consequences.**
- One codebase and one deploy, and a rule is enforced once for both doors.
- The functions need Firebase's pay-as-you-go plan, covered by the course GCP credit, with a budget alert.
- Some risks are accepted:
  - Group bots are Beta.
  - The free plan has an unpublished monthly message quota, so replies are one line.
  - The bot cannot ping people, so app push carries personal reminders.
- If group bots stop working, `notify` falls back to push only.
