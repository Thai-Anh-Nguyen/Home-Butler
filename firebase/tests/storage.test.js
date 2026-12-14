import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { deleteObject, getBytes, ref, uploadBytes } from "firebase/storage";
import { ALICE, BOB, HOUSE, MANAGER, STRANGER, createEnv, seed, storageAs } from "./setup.js";

let env;
beforeAll(async () => { env = await createEnv(); });
afterAll(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.clearStorage();
  await seed(env);
});

const img = new Uint8Array([0xff, 0xd8, 0xff]);
const jpeg = { contentType: "image/jpeg" };
const up = (uid, path, meta = jpeg, data = img) => uploadBytes(ref(storageAs(env, uid), path), data, meta);

describe("proof photos", () => {
  // A fresh path per test: emulator storage isn't always empty between tests,
  // and uploads may not overwrite.
  let path;
  beforeEach(() => { path = `houses/${HOUSE}/proofs/${randomUUID()}/photo.jpg`; });

  it("members upload images; others cannot", async () => {
    await assertSucceeds(up(ALICE, path));
    await assertFails(up(STRANGER, `houses/${HOUSE}/proofs/u1/x.jpg`));
    await assertFails(up(null, `houses/${HOUSE}/proofs/u1/y.jpg`));
  });

  it("only images, under 5 MB", async () => {
    await assertFails(up(ALICE, `houses/${HOUSE}/proofs/u1/a.txt`, { contentType: "text/plain" }));
    await assertFails(up(ALICE, `houses/${HOUSE}/proofs/u1/big.jpg`, jpeg, new Uint8Array(5 * 1024 * 1024 + 1)));
  });

  it("members of another house cannot read proofs", async () => {
    await up(ALICE, path);
    await assertSucceeds(getBytes(ref(storageAs(env, MANAGER), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });

  it("nobody overwrites from the client", async () => {
    await up(ALICE, path);
    await assertFails(up(ALICE, path));
  });

  it("nobody deletes from the client", async () => {
    await up(ALICE, path);
    await assertFails(deleteObject(ref(storageAs(env, MANAGER), path)));
  });
});

describe("receipts", () => {
  it("a member uploads a receipt only to their own share", async () => {
    await assertSucceeds(up(ALICE, `houses/${HOUSE}/receipts/b1_${ALICE}/${randomUUID()}.jpg`));
    await assertFails(up(ALICE, `houses/${HOUSE}/receipts/b1_${BOB}/r.jpg`));
    await assertFails(up(ALICE, `houses/${HOUSE}/receipts/b1_x_${ALICE}/r.jpg`));
    await assertFails(up(STRANGER, `houses/${HOUSE}/receipts/b1_${STRANGER}/r.jpg`));
  });

  it("house members can see receipts; other houses cannot", async () => {
    const path = `houses/${HOUSE}/receipts/b1_${ALICE}/${randomUUID()}.jpg`;
    await up(ALICE, path);
    await assertSucceeds(getBytes(ref(storageAs(env, MANAGER), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });
});

describe("bill photos and QR", () => {
  it("only the Manager uploads bill photos; every member sees them (they're posted to the group)", async () => {
    const path = `houses/${HOUSE}/bills/${randomUUID()}/bill.jpg`;
    await assertFails(up(ALICE, path));
    await assertSucceeds(up(MANAGER, path));
    await assertSucceeds(getBytes(ref(storageAs(env, ALICE), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });

  it("bill photos up to 10 MB", async () => {
    await assertSucceeds(up(MANAGER, `houses/${HOUSE}/bills/u1/big.jpg`, jpeg, new Uint8Array(6 * 1024 * 1024)));
    await assertFails(up(MANAGER, `houses/${HOUSE}/bills/u1/huge.jpg`, jpeg, new Uint8Array(10 * 1024 * 1024 + 1)));
  });

  it("Manager sets the QR; every member can see it", async () => {
    const path = `houses/${HOUSE}/qr/qr.png`;
    await assertFails(up(ALICE, path, { contentType: "image/png" }));
    await assertSucceeds(up(MANAGER, path, { contentType: "image/png" }));
    await assertSucceeds(getBytes(ref(storageAs(env, ALICE), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });
});
