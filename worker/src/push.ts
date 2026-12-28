// Web Push, by hand on WebCrypto: a message encrypted for one browser (RFC 8291, aes128gcm) and signed as coming from
// this server (VAPID, RFC 8292). The browser's own push service (Google's for Chrome) delivers it, page open or not.

export type PushSubscriptionData = { endpoint: string; keys: { p256dh: string; auth: string } };
export type VapidKeys = { publicKey: string; privateKey: JsonWebKey };

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
const RECORD = 4096;
const TTL = 3600; // s: a browser that is away for longer does not hear about it
const utf8 = (s: string) => new TextEncoder().encode(s);

export function toBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const all = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...all)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function newVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify'])) as CryptoKeyPair;
  return {
    publicKey: toBase64Url((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
    privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
  };
}

// What a browser hands over when it subscribes, or null if it is not that.
export function readSubscription(raw: unknown): PushSubscriptionData | null {
  const s = raw as Partial<PushSubscriptionData> | null;
  if (typeof s?.endpoint !== 'string' || s.endpoint.length > 1024) return null;
  if (typeof s.keys?.p256dh !== 'string' || typeof s.keys.auth !== 'string') return null;
  try {
    if (new URL(s.endpoint).protocol !== 'https:') return null;
    if (fromBase64Url(s.keys.p256dh).length !== 65 || fromBase64Url(s.keys.auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
}

async function derive(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

// The message, readable only by the subscribed browser. The key pair and salt are new each time (given only by tests).
export async function encrypt(text: string, keys: PushSubscriptionData['keys'], pair?: CryptoKeyPair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const mine = pair ?? ((await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])) as CryptoKeyPair);
  const myPublic = new Uint8Array((await crypto.subtle.exportKey('raw', mine.publicKey)) as ArrayBuffer);
  const theirPublic = fromBase64Url(keys.p256dh);
  const theirs = await crypto.subtle.importKey('raw', theirPublic, CURVE, false, []);
  // `public` is the standard's name for it; the Workers types spell it `$public`.
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs } as unknown as SubtleCryptoDeriveKeyAlgorithm, mine.privateKey, 256));
  const secret = await derive(shared, fromBase64Url(keys.auth), join(utf8('WebPush: info\0'), theirPublic, myPublic), 32);
  const contentKey = await derive(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await derive(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(utf8(text), new Uint8Array([2])));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, RECORD);
  return join(salt, size, new Uint8Array([myPublic.length]), myPublic, new Uint8Array(sealed));
}

async function vapidHeader(endpoint: string, vapid: VapidKeys, subject: string): Promise<string> {
  const part = (value: unknown) => toBase64Url(utf8(JSON.stringify(value)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject };
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`;
  const key = await crypto.subtle.importKey('jwk', vapid.privateKey, SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${vapid.publicKey}`;
}

// 'gone': the browser has dropped the subscription, and it is of no more use.
export async function sendPush(to: PushSubscriptionData, message: unknown, vapid: VapidKeys, subject: string): Promise<'sent' | 'gone' | 'failed'> {
  const response = await fetch(to.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(to.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(TTL),
      Urgency: 'high',
    },
    body: await encrypt(JSON.stringify(message), to.keys),
    signal: AbortSignal.timeout(10_000),
  });
  await response.body?.cancel();
  if (response.ok) return 'sent';
  console.error('join push refused', response.status);
  return response.status === 404 || response.status === 410 ? 'gone' : 'failed';
}
