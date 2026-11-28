import { verifyKey } from "discord-interactions";

const YOUTUBE_ALGORITHMS: Record<string, string> = {
  sha1: "SHA-1",
  sha256: "SHA-256",
  sha384: "SHA-384",
  sha512: "SHA-512",
};

const TWITCH_MESSAGE_MAX_AGE_MS = 600_000;

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hmacHex(
  algorithm: string,
  secret: string,
  data: ArrayBuffer | Uint8Array
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return toHex(sig);
}

export async function verifyYoutubeSignature(
  body: ArrayBuffer,
  signature: string | null | undefined,
  secret: string | undefined
): Promise<boolean> {
  if (!secret) return true;
  if (!signature) return false;
  const idx = signature.indexOf("=");
  if (idx <= 0) return false;
  const method = signature.slice(0, idx).trim().toLowerCase();
  const value = signature.slice(idx + 1).trim().toLowerCase();
  const alg = YOUTUBE_ALGORITHMS[method];
  if (!alg || !value) return false;

  const expected = await hmacHex(alg, secret, body);
  return constantTimeEqual(value, expected);
}

export async function verifyTwitchSignature(
  messageId: string | null | undefined,
  timestamp: string | null | undefined,
  body: ArrayBuffer,
  signature: string | null | undefined,
  secret: string | undefined
): Promise<boolean> {
  if (!secret || !messageId || !timestamp || !signature) return false;
  const encoder = new TextEncoder();
  const prefix = encoder.encode(messageId + timestamp);
  const bodyBytes = new Uint8Array(body);
  const combined = new Uint8Array(prefix.length + bodyBytes.length);
  combined.set(prefix, 0);
  combined.set(bodyBytes, prefix.length);

  const expected = "sha256=" + (await hmacHex("SHA-256", secret, combined));
  return constantTimeEqual(signature.toLowerCase(), expected);
}

export function isTwitchTimestampFresh(
  timestamp: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!timestamp) return false;
  const parsed = Date.parse(timestamp);
  if (Number.isNaN(parsed)) return false;
  return Math.abs(nowMs - parsed) <= TWITCH_MESSAGE_MAX_AGE_MS;
}

export async function verifyDiscordSignature(
  rawBody: string,
  signature: string | null | undefined,
  timestamp: string | null | undefined,
  publicKey: string
): Promise<boolean> {
  if (!signature || !timestamp || !publicKey) return false;
  return verifyKey(rawBody, signature, timestamp, publicKey);
}
