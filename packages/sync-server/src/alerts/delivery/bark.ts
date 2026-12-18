// Bark (https://github.com/Finb/Bark): an iOS app that shows pushes relayed
// by a Bark server (hosted: api.day.app). Pushes are end-to-end encrypted,
// so the server and Apple see only the device key, the IV, an opaque id and
// the ciphertext (docs/big-money/ALERTS.md, Phone delivery).
//
// The format follows Bark's source at master 4fbac547 (2026-12-09; line
// numbers in ALERTS.md):
// - Model/Algorithm.swift: AES-128/192/256 in CBC, ECB or GCM; the key is
//   that many characters, a GCM IV is 12 characters, both used as bytes.
// - CiphertextProcessor.swift: the ciphertext is base64 and decrypts to a
//   JSON object whose keys replace the notification's (title, body, group);
//   later processors read level, url and isarchive from it.
// - CryptoSwift GCM `.combined`: the 16-byte tag follows the ciphertext.
// - bark-server route_push.go: POST /push with JSON; `id` (the APNs
//   collapse id) and every other key travel in clear.
import { createCipheriv, randomInt } from 'node:crypto';

/** AES-256: Bark's key is exactly 32 characters. */
export const BARK_KEY_LENGTH = 32;
/** GCM: Bark's IV is exactly 12 characters. */
export const BARK_IV_LENGTH = 12;

const ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Random ASCII letters and digits: what Bark's settings accept as typed. */
export function randomBarkText(length: number): string {
  let text = '';
  for (let i = 0; i < length; i += 1) {
    text += ALPHABET[randomInt(ALPHABET.length)];
  }
  return text;
}

/** Bark's interruption levels; `critical` (rings through silent) is never sent. */
export type BarkLevel = 'passive' | 'active' | 'timeSensitive';

/** What the phone shows; all of it travels inside the ciphertext. */
export type BarkMessage = {
  title: string;
  body: string;
  level: BarkLevel;
  /** Opens Big Money at the alert: an id only, never an amount or a name. */
  url: string;
};

export type BarkConfig = {
  /** The Bark server's origin, https (default https://api.day.app). */
  server: string;
  deviceKey: string;
  /** 32 ASCII characters, set in Bark as AES256, GCM. */
  key: string;
};

/** The JSON Bark decrypts, with its lowercase keys. */
function plaintext(message: BarkMessage) {
  return JSON.stringify({
    title: message.title,
    body: message.body,
    level: message.level,
    url: message.url,
    group: 'Big Money',
    // Kept in Bark's own history, which works offline.
    isarchive: '1',
  });
}

/** AES-256-GCM, as Bark decrypts it: base64 of the ciphertext and its tag. */
export function encryptForBark(message: BarkMessage, key: string, iv: string) {
  if (key.length !== BARK_KEY_LENGTH || !/^[\x21-\x7e]+$/.test(key)) {
    throw new Error('bark-key-invalid');
  }
  if (iv.length !== BARK_IV_LENGTH || !/^[\x21-\x7e]+$/.test(iv)) {
    throw new Error('bark-iv-invalid');
  }
  const cipher = createCipheriv(
    'aes-256-gcm',
    Buffer.from(key, 'utf8'),
    Buffer.from(iv, 'utf8'),
  );
  const sealed = Buffer.concat([
    cipher.update(plaintext(message), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return sealed.toString('base64');
}

/**
 * The request to the Bark server. Only these four fields are in clear: the
 * device key (who), the IV, an opaque id (so a changed alert replaces its
 * notification) and the ciphertext.
 */
export function barkRequest(
  config: BarkConfig,
  message: BarkMessage,
  id: string,
  iv: string = randomBarkText(BARK_IV_LENGTH),
) {
  return {
    url: `${config.server}/push`,
    body: {
      device_key: config.deviceKey,
      ciphertext: encryptForBark(message, config.key, iv),
      iv,
      id,
    },
  };
}

/** What a send came to, in our words only (never the server's text). */
export type BarkOutcome =
  | { kind: 'sent' }
  /** The phone is no longer registered: stop sending to it. */
  | { kind: 'gone'; code: string }
  /** Try again later: the server or the network is down, or busy. */
  | { kind: 'retry'; code: string }
  | { kind: 'failed'; code: string };

/** Classifies Bark's answer (bark-server router.go and route_push.go). */
export function classifyBark(status: number, body: unknown): BarkOutcome {
  const message =
    typeof body === 'object' &&
    body !== null &&
    'message' in body &&
    typeof body.message === 'string'
      ? body.message
      : '';
  if (status === 200) return { kind: 'sent' };
  if (
    status === 400 &&
    /failed to get device token|device token invalid/i.test(message)
  ) {
    return { kind: 'gone', code: 'BARK_DEVICE_UNKNOWN' };
  }
  if (/BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(message)) {
    return { kind: 'gone', code: 'BARK_DEVICE_UNREGISTERED' };
  }
  if (status === 410) return { kind: 'gone', code: 'BARK_DEVICE_GONE' };
  if (status === 429) return { kind: 'retry', code: 'BARK_RATE_LIMITED' };
  if (status >= 500 || status === 405 || status === 408) {
    return { kind: 'retry', code: 'BARK_SERVER_ERROR' };
  }
  return { kind: 'failed', code: `BARK_HTTP_${status}` };
}

/** Sends a request (fetch in production, a fake in tests). */
export type BarkTransport = (
  url: string,
  body: object,
  signal: AbortSignal,
) => Promise<{ status: number; body: unknown }>;

export const fetchTransport: BarkTransport = async (url, body, signal) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
    signal,
    redirect: 'error',
  });
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { status: response.status, body: parsed };
};

/** Sends one push. A network failure or a timeout is a retry. */
export async function sendBark(
  transport: BarkTransport,
  config: BarkConfig,
  message: BarkMessage,
  id: string,
  timeoutMs = 10_000,
): Promise<BarkOutcome> {
  const request = barkRequest(config, message, id);
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const { status, body } = await transport(request.url, request.body, signal);
    return classifyBark(status, body);
  } catch {
    return { kind: 'retry', code: 'BARK_UNREACHABLE' };
  }
}

/** Bark's hosted server: the only one anyone may send to. */
export const HOSTED_BARK = 'https://api.day.app';
const DEVICE_KEY = /^[A-Za-z0-9]{8,64}$/;

/**
 * Bark's push URL as the app shows it (`https://api.day.app/<key>/...`),
 * or a device key alone, for the hosted server. Another Bark server
 * (`https://host/prefix/<key>`, the key last) comes back as its `server`:
 * the caller lets only the server owner use one, since the sync server
 * would send requests there and report what came back. Https only, with no user name.
 */
export function parseBarkTarget(
  input: string,
): { server: string; deviceKey: string } | null {
  // Copied from Bark or a message, the URL can carry spaces, line breaks and
  // invisible characters (zero-width, soft hyphen, byte-order mark); a URL
  // and a device key hold none of them.
  const text = input.replace(/[\s­​-‍⁠﻿]/g, '');
  if (DEVICE_KEY.test(text)) {
    return { server: HOSTED_BARK, deviceKey: text };
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  if (url.origin === HOSTED_BARK) {
    // The hosted URL may go on with a title and body after the key.
    const [deviceKey] = segments;
    if (!deviceKey || !DEVICE_KEY.test(deviceKey)) return null;
    return { server: HOSTED_BARK, deviceKey };
  }
  // Another server may sit under a path prefix: keep it.
  const deviceKey = segments.at(-1);
  if (!deviceKey || !DEVICE_KEY.test(deviceKey)) return null;
  const prefix = segments
    .slice(0, -1)
    .map(segment => `/${segment}`)
    .join('');
  return { server: url.origin + prefix, deviceKey };
}
