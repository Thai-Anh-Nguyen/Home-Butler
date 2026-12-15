/**
 * zaloWebhook: Zalo calls this HTTPS function for every message that mentions
 * the bot (deployed; `setWebhook` points here). Locally, `bot:poll` feeds the
 * same handler from getUpdates instead.
 *
 * Only requests carrying our secret in X-Bot-Api-Secret-Token are accepted
 * (architecture §6).
 */
import { timingSafeEqual } from "node:crypto";
import { logger } from "firebase-functions/v2";
import { onRequest } from "firebase-functions/v2/https";
import { ZaloUpdate, handleUpdate } from "./handler";
import { ZALO_SECRETS } from "../secrets";

function sameSecret(given: string | undefined, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const zaloWebhook = onRequest({ secrets: ZALO_SECRETS }, async (req, res) => {
  if (req.method !== "POST") {
    res.status(405).end();
    return;
  }
  if (!sameSecret(req.get("x-bot-api-secret-token"), process.env.ZALO_WEBHOOK_SECRET)) {
    logger.warn("zaloWebhook: bad or missing secret");
    res.status(403).end();
    return;
  }
  // Zalo sends the update itself; getUpdates wraps it in { ok, result }. Accept both.
  const body = req.body as ZaloUpdate | { result?: ZaloUpdate };
  const update = ("result" in body && body.result ? body.result : body) as ZaloUpdate;
  try {
    const outcome = await handleUpdate(update);
    logger.info("zaloWebhook", outcome);
  } catch (e) {
    logger.error("zaloWebhook failed", { message: (e as Error).message });
  }
  // Always 200 once authenticated, so Zalo doesn't retry a message we already handled.
  res.status(200).json({ ok: true });
});
