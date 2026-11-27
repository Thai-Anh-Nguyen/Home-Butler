import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { getBytes, ref, uploadBytes } from "firebase/storage";
import { ALICE, HOUSE, MANAGER, STRANGER, createEnv, seed, storageAs } from "./setup.js";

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
  const path = `houses/${HOUSE}/proofs/t1/photo.jpg`;

  it("members upload images; others cannot", async () => {
    await assertSucceeds(up(ALICE, path));
    await assertFails(up(STRANGER, `houses/${HOUSE}/proofs/t1/x.jpg`));
    await assertFails(up(null, `houses/${HOUSE}/proofs/t1/y.jpg`));
  });

  it("only images, under 5 MB", async () => {
    await assertFails(up(ALICE, `houses/${HOUSE}/proofs/t1/a.txt`, { contentType: "text/plain" }));
    await assertFails(up(ALICE, `houses/${HOUSE}/proofs/t1/big.jpg`, jpeg, new Uint8Array(5 * 1024 * 1024 + 1)));
  });

  it("members of another house cannot read proofs", async () => {
    await up(ALICE, path);
    await assertSucceeds(getBytes(ref(storageAs(env, MANAGER), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });
});

describe("bill images and QR", () => {
  it("only the Manager uploads and reads bill images", async () => {
    const path = `houses/${HOUSE}/bills/j1/bill.jpg`;
    await assertFails(up(ALICE, path));
    await assertSucceeds(up(MANAGER, path));
    await assertFails(getBytes(ref(storageAs(env, ALICE), path)));
  });

  it("Manager sets the QR; every member can see it", async () => {
    const path = `houses/${HOUSE}/qr/qr.png`;
    await assertFails(up(ALICE, path, { contentType: "image/png" }));
    await assertSucceeds(up(MANAGER, path, { contentType: "image/png" }));
    await assertSucceeds(getBytes(ref(storageAs(env, ALICE), path)));
    await assertFails(getBytes(ref(storageAs(env, STRANGER), path)));
  });
});
