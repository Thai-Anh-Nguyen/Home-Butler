/**
 * Bot command parser (architecture §3.5). Pure: message text → Command.
 *
 * Zalo only delivers messages that @mention the bot, and delivers mentions as
 * plain text ("@Bot butler trash done", "@Bot butler ok @Trương Phong").
 * Case and accents don't matter. A trailing number picks a bill ("paid 7").
 * Chore keywords and member names are matched later, against the house's data.
 */
import { normalizeName } from "../names";

export type Command =
  | { type: "help" }
  | { type: "turns" }
  | { type: "bill"; billNo?: number }
  | { type: "paid"; billNo?: number }
  | { type: "ok"; target: "all" | { name: string }; billNo?: number }
  | { type: "done"; keyword: string }
  | { type: "full"; keyword: string }
  | { type: "flag"; keyword: string }
  | { type: "undo"; keyword: string }
  | { type: "unknown" };

/** Lower-case, accent-free text with the bot's own @mention removed. */
export function stripMention(text: string, botName: string): string {
  const body = normalizeName(text);
  const bot = normalizeName(botName);
  if (!bot) return body;
  // Remove "@bot name" wherever Zalo put it (usually first).
  const words = body.split(" ");
  const botWords = bot.split(" ");
  for (let i = 0; i <= words.length - botWords.length; i++) {
    const w = words.slice(i, i + botWords.length);
    w[0] = w[0].replace(/^@+/, "");
    if (w.join(" ") === bot) {
      words.splice(i, botWords.length);
      break;
    }
  }
  return words.join(" ").replace(/^@+/, "").trim();
}

/** Split a trailing bill number off: "paid 7" → ["paid", 7]. */
function trailingNumber(words: string[]): [string[], number | undefined] {
  const last = words[words.length - 1];
  if (words.length > 1 && /^#?\d{1,4}$/.test(last)) return [words.slice(0, -1), Number(last.replace("#", ""))];
  return [words, undefined];
}

export function parseCommand(text: string, botName: string): Command {
  const clean = stripMention(text, botName).replace(/[.!?,]+$/g, "").trim();
  if (!clean) return { type: "help" };
  const [words, billNo] = trailingNumber(clean.split(" "));
  const [first, ...rest] = words;
  const arg = rest.join(" ").trim();
  const withNo = billNo === undefined ? {} : { billNo };

  switch (first) {
    case "help":
      return words.length === 1 ? { type: "help" } : { type: "unknown" };
    case "turns":
    case "turn":
      return words.length === 1 ? { type: "turns" } : { type: "unknown" };
    case "bill":
    case "bills":
      return words.length === 1 ? { type: "bill", ...withNo } : { type: "unknown" };
    case "paid":
      return words.length === 1 ? { type: "paid", ...withNo } : { type: "unknown" };
    case "ok":
    case "okay": {
      if (!arg) return { type: "unknown" };
      const name = arg.replace(/^@+/, "").trim();
      return { type: "ok", target: name === "all" || name === "everyone" ? "all" : { name }, ...withNo };
    }
    case "flag":
    case "undo":
      return rest.length === 1 && billNo === undefined ? { type: first, keyword: rest[0] } : { type: "unknown" };
    case "done":
      return rest.length === 1 && billNo === undefined ? { type: "done", keyword: rest[0] } : { type: "unknown" };
  }

  // "<chore> done" / "<chore> full"
  if (words.length === 2 && billNo === undefined && (words[1] === "done" || words[1] === "full")) {
    return { type: words[1], keyword: words[0] };
  }
  return { type: "unknown" };
}
