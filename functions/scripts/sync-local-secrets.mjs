// Copy the Zalo secrets from the root .env into functions/.secret.local, which
// the Functions emulator reads for defineSecret(). Both files are git-ignored.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const envFile = new URL(".env", root);
const keys = ["ZALO_BOT_TOKEN", "ZALO_WEBHOOK_SECRET"];
const env = existsSync(envFile)
  ? Object.fromEntries(readFileSync(envFile, "utf8").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]))
  : {};
const lines = keys.map((k) => `${k}=${env[k] ?? ""}`);
writeFileSync(new URL("functions/.secret.local", root), lines.join("\n") + "\n");
const missing = keys.filter((k) => !env[k]);
console.log(`functions/.secret.local written${missing.length ? ` (empty: ${missing.join(", ")})` : ""}.` +
  (missing.includes("ZALO_BOT_TOKEN") ? " Without a token the bot only logs." : ""));
