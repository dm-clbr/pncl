import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";

const encoder = new TextEncoder();
export const ttl = 30 * 60_000;
export type Grant = {
  username: string;
  salt: string;
  verifier: string;
  hub: string;
  leads: string;
  signingKey: string;
};

export function grantFrom(value: string): Grant {
  const grant = JSON.parse(atob(value));
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  if (
    !uuid.test(grant.hub) || !uuid.test(grant.leads) ||
    !/^[a-z0-9.-]{4,64}$/.test(grant.username) ||
    !/^[a-f0-9]{32}$/.test(grant.salt) ||
    ![grant.verifier, grant.signingKey].every((k) => /^[a-f0-9]{64}$/.test(k))
  ) throw Error();
  return grant;
}

export async function login(g: Grant, name: unknown, password: unknown) {
  if (
    typeof password !== "string" || password.length > 128 ||
    typeof name !== "string"
  ) return null;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: encoder.encode(g.salt),
      iterations: 600000,
    },
    key,
    256,
  );
  if (
    !timingSafeEqual(new Uint8Array(bits), Buffer.from(g.verifier, "hex")) ||
    name !== g.username
  ) return null;
  const expires = Date.now() + ttl;
  const payload = expires + "." + crypto.randomUUID();
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(g),
    encoder.encode(payload),
  );
  return {
    expires,
    ticket: payload + "." + Buffer.from(signature).toString("hex"),
  };
}

function signingKey(g: Grant) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(JSON.stringify(g)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function valid(g: Grant, ticket: unknown) {
  if (
    typeof ticket !== "string" ||
    !/^\d{13}\.[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(ticket)
  ) return false;
  const [expires, nonce, signature] = ticket.split(".");
  return Number(expires) > Date.now() && Number(expires) <= Date.now() + ttl &&
    await crypto.subtle.verify(
      "HMAC",
      await signingKey(g),
      new Uint8Array(Buffer.from(signature, "hex")),
      encoder.encode(expires + "." + nonce),
    );
}
