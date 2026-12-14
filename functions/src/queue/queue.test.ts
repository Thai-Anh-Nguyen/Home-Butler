import { describe, expect, it } from "vitest";
import { afterDone, currentTurn, syncQueue } from "./index";

describe("currentTurn", () => {
  it("is the front of the queue", () => {
    expect(currentTurn(["nhat", "phong", "toi"])).toBe("nhat");
  });

  it("is null for an empty queue", () => {
    expect(currentTurn([])).toBeNull();
  });
});

describe("afterDone (the doer goes to the back)", () => {
  it("the person whose turn it was moves to the back", () => {
    expect(afterDone(["nhat", "phong", "toi"], "nhat")).toEqual(["phong", "toi", "nhat"]);
  });

  it("someone covering moves to the back; the one whose turn it was stays at the front", () => {
    expect(afterDone(["nhat", "phong", "toi"], "phong")).toEqual(["nhat", "toi", "phong"]);
  });

  it("the last person doing it again changes nothing", () => {
    expect(afterDone(["nhat", "phong", "toi"], "toi")).toEqual(["nhat", "phong", "toi"]);
  });

  it("a full round returns to the start", () => {
    let q = ["a", "b", "c"];
    for (const doer of ["a", "b", "c"]) q = afterDone(q, doer);
    expect(q).toEqual(["a", "b", "c"]);
  });

  it("someone not in the queue leaves it unchanged", () => {
    expect(afterDone(["a", "b"], "guest")).toEqual(["a", "b"]);
  });

  it("does not mutate its input", () => {
    const q = ["a", "b", "c"];
    afterDone(q, "a");
    expect(q).toEqual(["a", "b", "c"]);
  });
});

describe("syncQueue (invariant 5)", () => {
  it("keeps the order of existing members", () => {
    expect(syncQueue(["c", "a", "b"], ["a", "b", "c"])).toEqual(["c", "a", "b"]);
  });

  it("removes members no longer in the chore", () => {
    expect(syncQueue(["c", "a", "b"], ["a", "b"])).toEqual(["a", "b"]);
  });

  it("adds new members at the back", () => {
    expect(syncQueue(["b", "a"], ["a", "b", "d", "c"])).toEqual(["b", "a", "d", "c"]);
  });

  it("drops duplicates", () => {
    expect(syncQueue(["a", "a", "b"], ["a", "b", "b"])).toEqual(["a", "b"]);
  });

  it("an empty member list empties the queue", () => {
    expect(syncQueue(["a"], [])).toEqual([]);
  });
});
