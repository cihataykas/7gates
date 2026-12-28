import { DurableObject } from 'cloudflare:workers';
import {
  cleanNetName,
  cleanSay,
  EVENTS,
  isEvent,
  PROTOCOL,
  readState,
  SAY_GAP_MS,
  sees,
  ROOM_CAP,
  STATE_HZ,
  type NetEvent,
  type NetRealm,
  type NetState,
  type Peer,
  type ServerMessage,
} from '../../src/app/world/net/protocol';
import { newVapidKeys, readSubscription, sendPush, type PushSubscriptionData, type VapidKeys } from './push';

// The world's presence server. A visitor opens one WebSocket at /v1/world and joins the room: the one shared world
// (a Durable Object), up to ROOM_CAP people. The room passes each visitor's state on to the others who can see their
// realm (`sees`: the same realm, and from the sky world every island), passes on what they say to that realm, and keeps everyone's headcounts. Nothing is stored: who is where lives on the sockets themselves
// (hibernation attachments), and is gone when they close. What is going on in a realm (the demon awake, see EVENTS)
// is kept in memory for as long as it lasts: when it began, told to everyone there and to whoever comes in. The only
// things in storage are today's list of who came in, for telling the owner (noteJoin), and the owner's browsers that
// are told by push notification.
// Based on zengarden-pvp (beatthemaster/pvp-worker): origins, hibernation, the rate window, unique names.

const ROOM_NAME = 'world';
const MAX_MESSAGE = 2048;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = STATE_HZ * 10 * 2; // twice what a well-behaved visitor sends

export interface Env {
  ROOM: DurableObjectNamespace<WorldRoom>;
  ALLOWED_ORIGINS: string;
  // Who is told by email when someone new comes in (see `noteJoin`): the owner's address, a verified Email Routing
  // destination kept as a secret (this repository is public), the address it comes from on the site's own domain, and
  // the origins whose visitors count (not a local copy of the site). Without them, nobody is told.
  EMAIL?: SendEmail;
  NOTIFY_TO?: string;
  NOTIFY_FROM?: string;
  NOTIFY_ORIGINS?: string;
  // The owner's key (a secret): whoever has it can have joins told to their browser too, at once (/notify on the site).
  // Without it no browser can subscribe.
  PUSH_KEY?: string;
}

// Joins are told by email in batches: the first one starts a short wait, and everyone who comes in meanwhile goes in
// the same mail. Each visitor at most once a day (a reconnect or a new tab is not a new visitor), and at most
// NOTE_MAX_PER_DAY mails a day, whatever happens.
const NOTE_WAIT_MS = 60_000;
const NOTE_MAX_PER_DAY = 40;
const NOTE_KEEP_IDS = 5000;
type NoteBook = { day: string; ids: string[]; mails: number; pending: string[]; pushes?: number };

// Joins are told by push the moment they happen, one by one, under the same once-a-day rule.
const PUSH_MAX_PER_DAY = 100;
const PUSH_MAX_BROWSERS = 10;
const PUSH_KEY_MIN = 16;
const PUSH_BODY_MAX = 4096;
const SITE = 'https://7gates.cihataykas.com';
type PushBook = { vapid: VapidKeys; to: PushSubscriptionData[] };
type PushNote = { title: string; body: string };

// What a socket carries: who it is, where they are (null until their first state), its rate window, when they last
// spoke, and whether it has been let go (replaced by a newer socket of the same visitor).
type Member = { id: string; name: string; s: NetState | null; n: number; at: number; said?: number; dead?: boolean };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/v1/health') return json({ ok: true, protocol: PROTOCOL });
    if (url.pathname === '/v1/push') return pushRoute(request, env);
    if (url.pathname !== '/v1/world') return json({ error: 'not_found' }, 404);
    if (!allowedOrigin(request.headers.get('Origin') ?? '', env.ALLOWED_ORIGINS)) return json({ error: 'origin_not_allowed' }, 403);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'expected_websocket' }, 426);
    if (Number(url.searchParams.get('v')) !== PROTOCOL) return json({ error: 'protocol_mismatch' }, 409);
    const name = cleanNetName(url.searchParams.get('name'));
    const key = url.searchParams.get('key') ?? '';
    if (name.length < 2 || !/^[A-Za-z0-9_-]{16,64}$/.test(key)) return json({ error: 'bad_request' }, 400);

    // Everyone meets in the one room.
    const target = new URL(url);
    target.searchParams.set('name', name);
    const response = await env.ROOM.get(env.ROOM.idFromName(ROOM_NAME)).fetch(new Request(target, request));
    return response.status === 409 ? json({ error: 'world_full' }, 503) : response;
  },
} satisfies ExportedHandler<Env>;

export class WorldRoom extends DurableObject<Env> {
  // When each event began (ms), while it lasts.
  private events = new Map<NetEvent, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alives are answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const name = url.searchParams.get('name') ?? '';
    const id = await publicId(url.searchParams.get('key') ?? '');

    // The same visitor again (a reconnect, another tab): the new socket takes over from the old one.
    const live = this.members();
    const same = live.filter(([, m]) => m.id === id);
    if (live.length - same.length >= ROOM_CAP) return json({ error: 'room_full' }, 409);
    for (const [ws] of same) {
      this.letGo(ws);
      ws.close(4000, 'replaced');
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    const taken = live.filter(([, m]) => m.id !== id).map(([, m]) => m.name);
    const member: Member = { id, name: uniqueName(name, taken), s: null, n: 0, at: Date.now() };
    server.serializeAttachment(member);
    this.send(server, { t: 'welcome', id, name: member.name, counts: this.counts() });
    if (allowedOrigin(request.headers.get('Origin') ?? '', this.env.NOTIFY_ORIGINS ?? '')) await this.noteJoin(id, member.name);
    return new Response(null, { status: 101, webSocket: client });
  }

  // Someone has come in: pushed to the owner's browsers now and put down for the next mail, unless they were already
  // today.
  private async noteJoin(id: string, name: string) {
    const mail = !!(this.env.EMAIL && this.env.NOTIFY_TO && this.env.NOTIFY_FROM);
    const push = !!(await this.ctx.storage.get<PushBook>('push'))?.to.length;
    if (!mail && !push) return;
    const book = await this.noteBook();
    if (book.ids.includes(id)) return;
    book.ids.push(id);
    if (book.ids.length > NOTE_KEEP_IDS) book.ids.splice(0, book.ids.length - NOTE_KEEP_IDS);
    const pushing = push && (book.pushes ?? 0) < PUSH_MAX_PER_DAY;
    if (pushing) book.pushes = (book.pushes ?? 0) + 1;
    if (mail) book.pending.push(name);
    await this.ctx.storage.put('notes', book);
    // Not waited for: the visitor's way in is not held up by it.
    if (pushing) this.ctx.waitUntil(this.push(joinPush(name, this.members().length)));
    if (mail && (await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + NOTE_WAIT_MS);
  }

  // The server's public key, which a browser subscribes with. The pair is made the first time and kept.
  async pushKey(): Promise<string> {
    return (await this.pushBook()).vapid.publicKey;
  }

  // One more browser of the owner's (its key already checked), told so at once: it shows that it works.
  async subscribe(to: PushSubscriptionData): Promise<boolean> {
    const book = await this.pushBook();
    book.to = [...book.to.filter((s) => s.endpoint !== to.endpoint), to].slice(-PUSH_MAX_BROWSERS);
    await this.ctx.storage.put('push', book);
    return this.push({ title: '7 Gates', body: 'Bildirimler açık. Biri girince buradan haber vereceğim.' }, to.endpoint);
  }

  private async pushBook(): Promise<PushBook> {
    const kept = await this.ctx.storage.get<PushBook>('push');
    if (kept) return kept;
    return this.ctx.blockConcurrencyWhile(async () => {
      const book = (await this.ctx.storage.get<PushBook>('push')) ?? { vapid: await newVapidKeys(), to: [] };
      await this.ctx.storage.put('push', book);
      return book;
    });
  }

  // To the owner's browsers (or one of them). Those that have let go of their subscription are forgotten.
  private async push(note: PushNote, only?: string): Promise<boolean> {
    const { vapid, to } = await this.pushBook();
    const gone = new Set<string>();
    let sent = false;
    await Promise.all(
      to
        .filter((s) => !only || s.endpoint === only)
        .map(async (s) => {
          try {
            const result = await sendPush(s, note, vapid, SITE);
            if (result === 'sent') sent = true;
            if (result === 'gone') gone.add(s.endpoint);
          } catch (e) {
            console.error('join push failed', e instanceof Error ? e.message : e);
          }
        }),
    );
    if (gone.size) {
      const book = await this.pushBook();
      await this.ctx.storage.put('push', { ...book, to: book.to.filter((s) => !gone.has(s.endpoint)) });
    }
    return sent;
  }

  // Today's record of who was told about (a new day starts it afresh, by Turkey's clock).
  private async noteBook(): Promise<NoteBook> {
    const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    const book = (await this.ctx.storage.get<NoteBook>('notes')) ?? { day, ids: [], mails: 0, pending: [] };
    return book.day === day ? book : { day, ids: [], mails: 0, pending: book.pending };
  }

  // The wait is over: one mail with everyone who came in meanwhile.
  async alarm(): Promise<void> {
    const book = await this.noteBook();
    const names = book.pending;
    book.pending = [];
    if (names.length && book.mails < NOTE_MAX_PER_DAY && this.env.EMAIL && this.env.NOTIFY_TO && this.env.NOTIFY_FROM) {
      book.mails += 1;
      const { subject, text } = joinMail(names, this.members().length);
      try {
        await this.env.EMAIL.send({ from: { email: this.env.NOTIFY_FROM, name: '7 Gates' }, to: this.env.NOTIFY_TO, subject, text });
      } catch (e) {
        console.error('join mail failed', e instanceof Error ? e.message : e);
      }
    }
    await this.ctx.storage.put('notes', book);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const m = ws.deserializeAttachment() as Member | null;
    if (!m || m.dead) return;
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) {
      ws.close(1009, 'message_too_large');
      return;
    }
    const now = Date.now();
    if (now - m.at > RATE_WINDOW_MS) {
      m.at = now;
      m.n = 0;
    }
    m.n += 1;
    if (m.n > RATE_MAX) {
      this.letGo(ws);
      ws.close(1008, 'rate_limited');
      return;
    }

    let payload: { t?: unknown; s?: unknown; text?: unknown };
    try {
      payload = JSON.parse(message) as typeof payload;
    } catch {
      ws.serializeAttachment(m);
      return;
    }
    if (payload.t === 'say') {
      this.say(ws, m, payload.text, now);
      return;
    }
    if (payload.t === 'wake') {
      this.wake(ws, m, (payload as { k?: unknown }).k, now);
      return;
    }
    const s = payload.t === 'state' ? readState(payload.s) : null;
    if (!s) {
      ws.serializeAttachment(m);
      return;
    }

    const before = m.s;
    m.s = s;
    ws.serializeAttachment(m);
    if (before && before.r === s.r) {
      this.broadcastSeen(s.r, { t: 'state', id: m.id, s }, ws);
      return;
    }
    // Into a realm (the first state is an arrival too). Each of the others: if they saw the old realm and see the new
    // one too (from the sky, someone diving into an island), it is just a move; otherwise they see them go, or come.
    // And they meet everyone they can see from here.
    const state: ServerMessage = { t: 'state', id: m.id, s };
    const join: ServerMessage = { t: 'join', peer: { id: m.id, name: m.name, s } };
    const gone: ServerMessage = { t: 'gone', id: m.id };
    for (const [other, o] of this.members()) {
      if (other === ws || !o.s) continue;
      const saw = !!before && sees(o.s.r, before.r);
      const see = sees(o.s.r, s.r);
      if (saw || see) this.send(other, saw && see ? state : see ? join : gone);
    }
    const peers: Peer[] = this.members()
      .filter(([other, o]) => other !== ws && !!o.s && sees(s.r, o.s.r))
      .map(([, o]) => ({ id: o.id, name: o.name, s: o.s! }));
    this.send(ws, { t: 'peers', peers, woke: this.woke(s.r, now) });
    if (before) this.calm(before.r);
    this.broadcast(null, { t: 'counts', counts: this.counts() });
  }

  // Someone wakes what happens in their realm: unless it is already going on there, it begins now. Either way everyone there is told when it began, the waker too, so they all play the same one.
  private wake(ws: WebSocket, m: Member, k: unknown, now: number) {
    ws.serializeAttachment(m);
    if (!isEvent(k) || !m.s || m.s.r !== EVENTS[k].realm) return;
    const began = this.events.get(k);
    if (began === undefined || now - began > EVENTS[k].life) this.events.set(k, now);
    this.broadcast(m.s.r, { t: 'woke', k, ago: now - this.events.get(k)! });
  }

  // What is going on in a realm (each event: ms since it began). Those that have run their time are let go.
  private woke(realm: NetRealm, now: number) {
    const out: Partial<Record<NetEvent, number>> = {};
    for (const [k, began] of this.events) {
      if (EVENTS[k].realm !== realm) continue;
      if (now - began > EVENTS[k].life) this.events.delete(k);
      else out[k] = now - began;
    }
    return Object.keys(out).length ? out : undefined;
  }

  // A realm nobody is left in: whatever was going on there is over.
  private calm(realm: NetRealm, except?: WebSocket) {
    if (this.members().some(([ws, o]) => ws !== except && o.s?.r === realm)) return;
    for (const k of this.events.keys()) if (EVENTS[k].realm === realm) this.events.delete(k);
  }

  // A line of chat: heard by everyone in the speaker's realm (the speaker too, as the room has it), no faster than
  // one per SAY_GAP_MS. Lines too soon after the last are dropped.
  private say(ws: WebSocket, m: Member, raw: unknown, now: number) {
    const text = cleanSay(raw);
    if (!m.s || !text || (m.said && now - m.said < SAY_GAP_MS)) {
      ws.serializeAttachment(m);
      return;
    }
    m.said = now;
    ws.serializeAttachment(m);
    this.broadcast(m.s.r, { t: 'said', id: m.id, name: m.name, text });
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    this.letGo(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // Already closed.
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.letGo(ws);
  }

  // A socket leaves: those who could see its realm see the visitor go (unless a newer socket of theirs is still here).
  private letGo(ws: WebSocket) {
    const m = ws.deserializeAttachment() as Member | null;
    if (!m || m.dead) return;
    m.dead = true;
    try {
      ws.serializeAttachment(m);
    } catch {
      // Closed already; nothing more to keep on it.
    }
    if (!m.s) return;
    if (this.members().some(([other, o]) => other !== ws && o.id === m.id)) return;
    this.broadcastSeen(m.s.r, { t: 'gone', id: m.id }, ws);
    this.calm(m.s.r, ws);
    this.broadcast(null, { t: 'counts', counts: this.counts() }, ws);
  }

  // The open, current sockets and who is on each.
  private members(): [WebSocket, Member][] {
    const out: [WebSocket, Member][] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const m = ws.deserializeAttachment() as Member | null;
      if (m && !m.dead) out.push([ws, m]);
    }
    return out;
  }

  private counts() {
    const counts: Partial<Record<NetRealm, number>> = {};
    for (const [, m] of this.members()) if (m.s) counts[m.s.r] = (counts[m.s.r] ?? 0) + 1;
    return counts;
  }

  // To everyone in a realm (null: everyone), but one.
  private broadcast(realm: NetRealm | null, message: ServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const [ws, m] of this.members()) {
      if (ws === except || (realm && m.s?.r !== realm)) continue;
      try {
        ws.send(text);
      } catch {
        // Closing; its close handler tidies up.
      }
    }
  }

  // To everyone who can see a realm (see `sees`), but one.
  private broadcastSeen(realm: NetRealm, message: ServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message);
    for (const [ws, m] of this.members()) {
      if (ws === except || !m.s || !sees(m.s.r, realm)) continue;
      try {
        ws.send(text);
      } catch {
        // Closing; its close handler tidies up.
      }
    }
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // Closing.
    }
  }
}

// What others know a visitor by: a hash of their private key, so seeing someone's id never lets you take their place.
async function publicId(key: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`world:${key}`));
  return Array.from(new Uint8Array(bytes).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

// /v1/push: GET the key to subscribe with, POST a browser's subscription with the owner's key (Authorization: Bearer).
async function pushRoute(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  if (!allowedOrigin(origin, env.ALLOWED_ORIGINS)) return json({ error: 'origin_not_allowed' }, 403);
  const reply = (value: unknown, status = 200) => {
    const response = json(value, status);
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.headers.set('Vary', 'Origin');
    return response;
  };
  if (request.method === 'OPTIONS') return reply({});
  if (!env.PUSH_KEY || env.PUSH_KEY.length < PUSH_KEY_MIN) return reply({ error: 'push_off' }, 503);
  const room = env.ROOM.get(env.ROOM.idFromName(ROOM_NAME));
  if (request.method === 'GET') return reply({ key: await room.pushKey() });
  if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  const given = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '');
  if (!(await sameKey(given, env.PUSH_KEY))) return reply({ error: 'wrong_key' }, 401);
  const text = await request.text();
  let to: PushSubscriptionData | null = null;
  try {
    if (text.length <= PUSH_BODY_MAX) to = readSubscription(JSON.parse(text));
  } catch {
    // Not JSON.
  }
  if (!to) return reply({ error: 'bad_request' }, 400);
  return reply({ ok: await room.subscribe(to) });
}

// Compared by hash, in constant time.
async function sameKey(a: string, b: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [x, y] = [await hash(a), await hash(b)];
  return x.reduce((differ, byte, i) => differ | (byte ^ y[i]), 0) === 0;
}

// The notification about someone who came in.
export function joinPush(name: string, online: number): PushNote {
  return { title: `${name} 7 Gates'e girdi`, body: `Şu an dünyada ${online} kişi var.` };
}

// The mail about who came in: their names (the first few, then how many more) and how many are in the world now.
export function joinMail(names: string[], online: number): { subject: string; text: string } {
  const shown = names.slice(0, 5);
  const more = names.length - shown.length;
  const who = more > 0 ? `${shown.join(', ')} ve ${more} kişi daha` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} ve ${shown[shown.length - 1]}` : shown[0];
  const subject = names.length === 1 ? `7 Gates: ${shown[0]} katıldı` : `7 Gates: ${names.length} kişi katıldı`;
  const text = `${who} 7 Gates'e katıldı.\nŞu an dünyada ${online} kişi var.\n\nhttps://7gates.cihataykas.com\n`;
  return { subject, text };
}

function uniqueName(base: string, existing: string[]): string {
  const used = new Set(existing.map((n) => n.toLocaleLowerCase()));
  if (!used.has(base.toLocaleLowerCase())) return base;
  for (let i = 2; i < 100; i += 1) {
    const next = `${Array.from(base).slice(0, Math.max(1, 15 - String(i).length)).join('')} ${i}`;
    if (!used.has(next.toLocaleLowerCase())) return next;
  }
  return `${Array.from(base).slice(0, 10).join('')} ${Date.now() % 1000}`;
}

function allowedOrigin(origin: string, configured: string): boolean {
  if (!origin) return false;
  return configured.split(',').map((v) => v.trim()).includes(origin);
}

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
}
