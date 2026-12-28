import { strict as assert } from "node:assert";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { grantFrom, login, ttl, valid } from "./auth.ts";

Deno.test("guest tickets expire and bind to a single grant and linked account pair", async () => {
  const salt = randomBytes(16).toString("hex");
  const password = randomBytes(24).toString("hex");
  const grant = grantFrom(btoa(JSON.stringify({
    username: "test.guest",
    salt,
    verifier: pbkdf2Sync(password, salt, 600000, 32, "sha256").toString("hex"),
    hub: crypto.randomUUID(),
    leads: crypto.randomUUID(),
    signingKey: randomBytes(32).toString("hex"),
  })));
  assert.equal(await login(grant, "other", password), null);
  assert.equal(await login(grant, grant.username, "wrong"), null);
  const session = await login(grant, grant.username, password);
  assert(session);
  assert(await valid(grant, session.ticket));
  for (const field of ["hub", "leads", "signingKey"]) {
    assert.equal(
      await valid({ ...grant, [field]: crypto.randomUUID() }, session.ticket),
      false,
    );
  }
  assert.equal(await valid(grant, session.ticket + "0"), false);
  const now = Date.now;
  try {
    Date.now = () => now() + ttl + 1;
    assert.equal(await valid(grant, session.ticket), false);
  } finally {
    Date.now = now;
  }
});
