import { describe, expect, it } from "vitest";
import { parseCommand, stripMention } from "./parse";

const BOT = "Bot butler";
const p = (text: string) => parseCommand(text, BOT);

describe("stripMention", () => {
  it("removes the bot's mention wherever it is", () => {
    expect(stripMention("@Bot butler trash done", BOT)).toBe("trash done");
    expect(stripMention("trash done @Bot butler", BOT)).toBe("trash done");
    expect(stripMention("@bot  BUTLER   paid", BOT)).toBe("paid");
  });

  it("keeps other mentions", () => {
    expect(stripMention("@Bot butler ok @Trương Phong", BOT)).toBe("ok @truong phong");
  });
});

describe("parseCommand", () => {
  it.each([
    ["@Bot butler help", { type: "help" }],
    ["@Bot butler", { type: "help" }],
    ["@Bot butler turns", { type: "turns" }],
    ["@Bot butler bill", { type: "bill" }],
    ["@Bot butler bill 7", { type: "bill", billNo: 7 }],
    ["@Bot butler paid", { type: "paid" }],
    ["@Bot butler Paid!", { type: "paid" }],
    ["@Bot butler paid 7", { type: "paid", billNo: 7 }],
    ["@Bot butler paid #12", { type: "paid", billNo: 12 }],
    ["@Bot butler ok all", { type: "ok", target: "all" }],
    ["@Bot butler ok everyone 3", { type: "ok", target: "all", billNo: 3 }],
    ["@Bot butler ok Nhat", { type: "ok", target: { name: "nhat" } }],
    ["@Bot butler ok @Trương Phong", { type: "ok", target: { name: "truong phong" } }],
    ["@Bot butler ok @Quốc Tới 8", { type: "ok", target: { name: "quoc toi" }, billNo: 8 }],
    ["@Bot butler trash done", { type: "done", keyword: "trash" }],
    ["@Bot butler TRASH DONE.", { type: "done", keyword: "trash" }],
    ["@Bot butler done trash", { type: "done", keyword: "trash" }],
    ["@Bot butler trash full", { type: "full", keyword: "trash" }],
    ["@Bot butler flag trash", { type: "flag", keyword: "trash" }],
    ["@Bot butler undo mop", { type: "undo", keyword: "mop" }],
  ] as const)("%s", (text, expected) => {
    expect(p(text)).toEqual(expected);
  });

  it.each([
    "@Bot butler hello",
    "@Bot butler check đi",
    "@Bot butler ok",
    "@Bot butler paid now please",
    "@Bot butler trash",
    "@Bot butler trash done 7",
    "@Bot butler flag",
    "@Bot butler undo the trash",
    "@Bot butler help me",
  ])("%s is unknown", (text) => {
    expect(p(text)).toEqual({ type: "unknown" });
  });
});
