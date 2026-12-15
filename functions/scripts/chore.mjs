// Emulator helper: set up chores as the Manager until the app's Chores screen
// exists (M4). Runs the real operations, so the same checks apply.
//
//   npm run chore -- list
//   npm run chore -- add dishes "Wash the dishes" oncall [--remind 3]
//   npm run chore -- add bins "Take the bins out" rotation --days mon,thu [--due 21]
//   npm run chore -- add fridge "Clean the fridge" everyone --day 15 [--due 20]
//   npm run chore -- remove dishes
//   npm run chore -- daily       run the 08:00 job now (today's tasks, reminders)
//   npm run chore -- deadlines   run the hourly job now (tasks past due → overdue)
//
// Every add takes --members nhat,phong (default: everyone, in that order = turn order).
// The emulator never fires schedules, so use daily/deadlines to make them happen.
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";

const PROJECT = "demo-homebutler";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
process.env.GCLOUD_PROJECT = PROJECT;
const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const require = createRequire(import.meta.url);
const { initializeApp } = await import("firebase-admin/app");
const { getFirestore } = await import("firebase-admin/firestore");
initializeApp({ projectId: PROJECT, storageBucket: `${PROJECT}.appspot.com` });
const chores = require("../lib/chores/ops");
const jobs = require("../lib/jobs/index");

const HOUSE = process.env.HOUSE_ID || "demo-house";
const house = getFirestore().doc(`houses/${HOUSE}`);
const managerId = (await house.get()).get("managerId");
if (!managerId) fail(`No house "${HOUSE}". Run npm run seed:demo first.`);
const asManager = { uid: managerId, houseId: HOUSE };

// Split "--flag value" options from positional words.
const opts = {};
const words = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith("--")) opts[argv[i].slice(2)] = argv[++i];
  else words.push(argv[i]);
}
const [command, ...rest] = words;

function fail(message) {
  console.error(message);
  process.exit(1);
}
const int = (v, what) => {
  const n = Number(v);
  if (v === undefined || !Number.isInteger(n)) fail(`${what} must be a whole number.`);
  return n;
};
const WEEKDAYS = { mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7 };
const DAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

async function byKeyword(keyword) {
  const snap = await house.collection("chores").where("active", "==", true).where("keyword", "==", keyword).get();
  if (snap.empty) fail(`No chore "${keyword}". See: npm run chore -- list`);
  return snap.docs[0];
}

try {
  switch (command) {
    case "list": {
      const snap = await house.collection("chores").where("active", "==", true).get();
      for (const d of snap.docs) {
        const c = d.data();
        const when = c.schedule?.type === "weekly" ? `every ${c.schedule.days.map((x) => DAY_NAMES[x]).join(", ")}`
          : c.schedule?.type === "monthly" ? `monthly on day ${c.schedule.day}` : "when needed";
        const extra = c.kind === "onCall" ? (c.remindAfterDays ? `, remind after ${c.remindAfterDays} days` : "") : `, due ${c.dueHour}:00`;
        console.log(`${c.keyword.padEnd(10)} ${c.name} · ${c.kind}, ${when}${extra} · turn order: ${c.queue.join(" → ")}`);
      }
      break;
    }

    case "add": {
      const [keyword, name, kindWord] = rest;
      const kind = { oncall: "onCall", rotation: "rotation", everyone: "everyone" }[kindWord?.toLowerCase()];
      if (!keyword || !name || !kind) fail('Usage: npm run chore -- add <keyword> "<name>" oncall|rotation|everyone [options]');
      const memberIds = opts.members ? opts.members.split(",").map((s) => s.trim())
        : (await house.collection("members").orderBy("joinedAt").get()).docs.map((d) => d.id);
      const input = { name, keyword, kind, memberIds };
      if (kind === "onCall" && opts.remind) input.remindAfterDays = int(opts.remind, "--remind");
      if (kind === "rotation") {
        if (!opts.days) fail("A rotation chore needs --days, e.g. --days mon,thu");
        const days = opts.days.split(",").map((d) => WEEKDAYS[d.trim().toLowerCase().slice(0, 3)]);
        if (days.some((d) => !d)) fail("--days takes weekday names: mon,tue,wed,thu,fri,sat,sun");
        input.schedule = { type: "weekly", days };
      }
      if (kind === "everyone") input.schedule = { type: "monthly", day: int(opts.day, "--day") };
      if (kind !== "onCall" && opts.due) input.dueHour = int(opts.due, "--due");
      await chores.saveChore(asManager, input);
      console.log(`Added "${keyword}". Try: @Bot butler ${keyword} done`);
      if (kind !== "onCall") console.log("Scheduled chores get a task on their day: npm run chore -- daily");
      break;
    }

    case "remove": {
      const doc = await byKeyword(rest[0]);
      await chores.deleteChore(asManager, { choreId: doc.id });
      console.log(`Removed "${rest[0]}" (its history is kept).`);
      break;
    }

    case "daily": {
      const events = await jobs.dailyForHouse(HOUSE);
      console.log(events.length ? events.map((e) => `• ${e.type}`).join("\n") : "Nothing to do today.");
      break;
    }

    case "deadlines": {
      const events = await jobs.deadlinesForHouse(HOUSE);
      console.log(events.length ? events.map((e) => `• ${e.type}`).join("\n") : "Nothing is past due.");
      break;
    }

    default:
      fail("Commands: list, add, remove, daily, deadlines. See the top of functions/scripts/chore.mjs.");
  }
} catch (e) {
  fail(e.message ?? String(e)); // OpError messages are written for people
}
process.exit(0);
