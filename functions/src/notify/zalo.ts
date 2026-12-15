/**
 * Zalo Bot Platform client: the only code that calls Zalo's send API.
 * https://bot.zaloplatforms.com/docs
 *
 * The token comes from the environment (Secret Manager when deployed,
 * functions/.secret.local in the emulator, .env for bot:poll). Without a token
 * the bot is off and messages are only logged.
 */
import { logger } from "firebase-functions/v2";

const API = "https://bot-api.zaloplatforms.com";
/** Zalo's text and caption limit. */
export const MAX_TEXT = 2000;

const token = () => process.env.ZALO_BOT_TOKEN?.trim() || null;

export function zaloEnabled(): boolean {
  return token() !== null;
}

function clip(text: string): string {
  return text.length <= MAX_TEXT ? text : `${text.slice(0, MAX_TEXT - 1)}…`;
}

async function post(method: string, body: BodyInit, headers: Record<string, string> = {}): Promise<boolean> {
  const t = token();
  if (!t) return false;
  try {
    const res = await fetch(`${API}/bot${t}/${method}`, { method: "POST", body, headers });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error_code?: number; description?: string };
    if (!json.ok) {
      // Never log the URL: it contains the token.
      logger.warn("zalo send failed", { method, code: json.error_code, description: json.description });
      return false;
    }
    return true;
  } catch (e) {
    logger.warn("zalo send error", { method, message: (e as Error).message });
    return false;
  }
}

export async function sendText(chatId: string, text: string): Promise<boolean> {
  logger.info("zalo text", { chatId, text });
  return post("sendMessage", JSON.stringify({ chat_id: chatId, text: clip(text) }), { "Content-Type": "application/json" });
}

/** Upload an image (JPEG/PNG/WebP, ≤ 10 MB) with an optional caption. */
export async function sendPhoto(chatId: string, image: Uint8Array, contentType: string, caption?: string): Promise<boolean> {
  logger.info("zalo photo", { chatId, bytes: image.length, caption });
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set("photo", new Blob([new Uint8Array(image)], { type: contentType }), contentType === "image/png" ? "photo.png" : "photo.jpg");
  if (caption) form.set("caption", clip(caption));
  return post("sendPhoto", form);
}
