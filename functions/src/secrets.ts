/**
 * Secrets (architecture §6). Deployed: Secret Manager. Emulator:
 * functions/.secret.local, written from the root .env by `npm run emulators`.
 * Functions that may message Zalo declare them; the values arrive as env vars.
 */
import { defineSecret } from "firebase-functions/params";

export const ZALO_BOT_TOKEN = defineSecret("ZALO_BOT_TOKEN");
export const ZALO_WEBHOOK_SECRET = defineSecret("ZALO_WEBHOOK_SECRET");

/** For functions that send to Zalo. */
export const SEND_SECRETS = [ZALO_BOT_TOKEN];
/** For the webhook: it sends replies and checks the caller. */
export const ZALO_SECRETS = [ZALO_BOT_TOKEN, ZALO_WEBHOOK_SECRET];
