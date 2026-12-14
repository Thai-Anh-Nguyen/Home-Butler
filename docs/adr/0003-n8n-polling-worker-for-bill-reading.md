# 0003: Bill reading runs in an n8n worker that polls a BillJob queue

**Status:** superseded by [0007](0007-zalo-bot-in-cloud-functions.md)

**Context.** Reading Vietnamese bill screenshots needs a vision model (Gemini free tier). The Google Cloud account may arrive late, and the reading step is the part most likely to be swapped or fail.

**Decision.** The app writes a `BillJob(pending)`. An n8n workflow polls Firestore every minute, downloads the image, calls Gemini, and writes the result back. It does not call the app and the app does not call it.

**Alternatives rejected.**
- Cloud Function calling Gemini directly: simpler, but ties the reading step into the backend deploy and the free-tier key into function config.
- n8n exposed through a webhook: needs a public endpoint to secure.

**Consequences.** Loose coupling: n8n can run on a laptop or a VM with no other change, and a failed reading just yields `status=failed` and the Manager types the amounts. Cost: up to a minute of latency, an extra always-on piece to run, and bills are read only when the worker is up.
