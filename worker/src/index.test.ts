import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import type { NetState, ServerMessage } from '../../src/app/world/net/protocol';
import { joinMail, type Env } from './index';

const origin = 'http://localhost:3001';
const worker = exports as unknown as { default: { fetch(request: Request): Promise<Response> } };

let keys = 0;
const newKey = () => `test-key-${String(++keys).padStart(8, '0')}-abcdef`;

type Client = { ws: WebSocket; inbox: ServerMessage[]; next(t: ServerMessage['t']): Promise<ServerMessage> };

async function connect(name: string, key = newKey()): Promise<Client> {
  const response = await worker.default.fetch(
    new Request(`https://world.test/v1/world?v=1&name=${encodeURIComponent(name)}&key=${key}`, {
      headers: { Origin: origin, Upgrade: 'websocket' },
    }),
  );
  expect(response.status).toBe(101);
  const ws = response.webSocket!;
  const inbox: ServerMessage[] = [];
  const waiting: { t: string; resolve: (m: ServerMessage) => void }[] = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data as string) as ServerMessage;
    const i = waiting.findIndex((w) => w.t === m.t);
    if (i >= 0) waiting.splice(i, 1)[0].resolve(m);
    else inbox.push(m);
  });
  ws.accept();
  const next = (t: ServerMessage['t']) => {
    const i = inbox.findIndex((m) => m.t === t);
    if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
    return new Promise<ServerMessage>((resolve, reject) => {
      waiting.push({ t, resolve });
      setTimeout(() => reject(new Error(`no ${t}`)), 2000);
    });
  };
  return { ws, inbox, next };
}

const at = (r: NetState['r'], x = 10, y = 20): NetState => ({ r, x, y, d: 'down', m: 'walk', f: -1 });
const say = (c: Client, s: NetState) => c.ws.send(JSON.stringify({ t: 'state', s }));
const settle = () => new Promise((r) => setTimeout(r, 50));

describe('world presence worker', () => {
  it('rejects other origins and plain requests', async () => {
    const foreign = await worker.default.fetch(
      new Request('https://world.test/v1/world?v=1&name=Ali&key=' + newKey(), { headers: { Origin: 'https://evil.example', Upgrade: 'websocket' } }),
    );
    expect(foreign.status).toBe(403);
    const plain = await worker.default.fetch(new Request('https://world.test/v1/world?v=1&name=Ali&key=' + newKey(), { headers: { Origin: origin } }));
    expect(plain.status).toBe(426);
  });

  it('welcomes a visitor and keeps names unique', async () => {
    const a = await connect('Ada');
    const welcome = await a.next('welcome');
    expect(welcome).toMatchObject({ t: 'welcome', name: 'Ada' });
    const b = await connect('ada');
    expect(await b.next('welcome')).toMatchObject({ name: 'ada 2' });
    a.ws.close();
    b.ws.close();
  });

  it('shows visitors to each other only within a realm', async () => {
    const a = await connect('Kemal');
    const b = await connect('Leyla');
    const c = await connect('Mert');
    const ids = await Promise.all([a, b, c].map(async (x) => ((await x.next('welcome')) as { id: string }).id));

    say(a, at('fountain'));
    expect(await a.next('peers')).toMatchObject({ peers: [] });
    say(b, at('fountain', 50, 60));
    expect(await a.next('join')).toMatchObject({ peer: { id: ids[1], name: 'Leyla' } });
    expect(await b.next('peers')).toMatchObject({ peers: [{ id: ids[0], s: { x: 10, y: 20 } }] });
    say(c, at('pier'));
    await c.next('peers');

    say(b, at('fountain', 70, 80));
    expect(await a.next('state')).toMatchObject({ id: ids[1], s: { x: 70, y: 80 } });
    await settle();
    expect(c.inbox.some((m) => m.t === 'state' || m.t === 'join')).toBe(false);

    // Crossing over: the old realm sees them go, the new one sees them come.
    say(b, at('pier'));
    expect(await a.next('gone')).toMatchObject({ id: ids[1] });
    expect(await c.next('join')).toMatchObject({ peer: { id: ids[1] } });

    b.ws.close();
    expect(await c.next('gone')).toMatchObject({ id: ids[1] });
    a.ws.close();
    c.ws.close();
  });

  it('shows the islands from the sky world, as one move when someone dives in', async () => {
    const sky = await connect('Gökay');
    const diver = await connect('Deniz');
    const islander = await connect('Ada');
    const ids = await Promise.all([sky, diver, islander].map(async (x) => ((await x.next('welcome')) as { id: string }).id));

    say(sky, at('world'));
    await sky.next('peers');
    // Someone already on an island is seen from the sky; the islander does not see the sky.
    say(islander, at('fountain', 30, 40));
    expect(await sky.next('join')).toMatchObject({ peer: { id: ids[2], s: { r: 'fountain' } } });
    expect(await islander.next('peers')).toMatchObject({ peers: [] });

    say(diver, at('world', 500, 500));
    expect(await sky.next('join')).toMatchObject({ peer: { id: ids[1] } });
    const seen = (await diver.next('peers')) as { peers: { id: string }[] };
    expect(seen.peers.map((p) => p.id).sort()).toEqual([ids[0], ids[2]].sort());

    // Diving in: the sky sees a move (no going and coming), the island sees them come, they now see only the island.
    say(diver, at('fountain', 60, 70));
    expect(await sky.next('state')).toMatchObject({ id: ids[1], s: { r: 'fountain', x: 60 } });
    expect(await islander.next('join')).toMatchObject({ peer: { id: ids[1] } });
    expect(await diver.next('peers')).toMatchObject({ peers: [{ id: ids[2] }] });
    await settle();
    expect(sky.inbox.some((m) => m.t === 'gone' || m.t === 'join')).toBe(false);

    // Moving about on the island is seen from the sky too.
    say(islander, at('fountain', 35, 45));
    expect(await sky.next('state')).toMatchObject({ id: ids[2], s: { x: 35 } });
    expect(await diver.next('state')).toMatchObject({ id: ids[2] });

    // Back out: the island sees them go, the sky sees one more move.
    say(diver, at('world', 520, 520));
    expect(await islander.next('gone')).toMatchObject({ id: ids[1] });
    expect(await sky.next('state')).toMatchObject({ id: ids[1], s: { r: 'world' } });

    islander.ws.close();
    expect(await sky.next('gone')).toMatchObject({ id: ids[2] });
    sky.ws.close();
    diver.ws.close();
  });

  it('lets a reconnect take over without a ghost', async () => {
    const key = newKey();
    const a = await connect('Selin', key);
    await a.next('welcome');
    const watcher = await connect('Deniz');
    await watcher.next('welcome');
    say(a, at('meadow'));
    say(watcher, at('meadow'));
    await watcher.next('peers');
    const again = await connect('Selin', key);
    expect(await again.next('welcome')).toMatchObject({ name: 'Selin' });
    expect(await watcher.next('gone')).toBeTruthy();
    say(again, at('meadow'));
    expect(await watcher.next('join')).toMatchObject({ peer: { name: 'Selin' } });
    again.ws.close();
    watcher.ws.close();
  });
});

describe('world chat', () => {
  it('is heard in the speaker’s realm only, cleaned and paced', async () => {
    const a = await connect('Nur');
    const b = await connect('Oya');
    const c = await connect('Pelin');
    await Promise.all([a, b, c].map((x) => x.next('welcome')));
    say(a, at('court'));
    say(b, at('court'));
    say(c, at('glade'));
    await Promise.all([a, b, c].map((x) => x.next('peers')));

    a.ws.send(JSON.stringify({ t: 'say', text: '  merhaba\n‮dünya  ' + 'x'.repeat(200) }));
    const heard = (await b.next('said')) as { name: string; text: string };
    expect(heard.name).toBe('Nur');
    expect(heard.text.startsWith('merhaba dünya')).toBe(true);
    expect(Array.from(heard.text).length).toBe(120);
    expect(await a.next('said')).toMatchObject({ name: 'Nur' });

    // Too soon after the last: dropped.
    a.ws.send(JSON.stringify({ t: 'say', text: 'again' }));
    await settle();
    expect(b.inbox.some((m) => m.t === 'said')).toBe(false);
    expect(c.inbox.some((m) => m.t === 'said')).toBe(false);
    [a, b, c].forEach((x) => x.ws.close());
  });
});

describe('what everyone sees', () => {
  it('passes on the room, the coffee and how far along they are, and drops what is not one', async () => {
    const a = await connect('Ece');
    const b = await connect('Fikret');
    await Promise.all([a, b].map((x) => x.next('welcome')));
    say(a, at('city'));
    await a.next('peers');
    say(b, { ...at('city'), o: 'cafe', c: 2, v: 0.333, m: 'caught' } as NetState);
    expect(await a.next('join')).toMatchObject({ peer: { s: { o: 'cafe', c: 2, v: 0.33, m: 'caught' } } });
    say(b, { ...at('city', 11), o: 'Café!', c: 7, v: 5 } as NetState);
    const moved = (await a.next('state')) as { s: NetState };
    expect(moved.s).toMatchObject({ x: 11, v: 1 });
    expect(moved.s.o).toBeUndefined();
    expect(moved.s.c).toBeUndefined();
    [a, b].forEach((x) => x.ws.close());
  });

  it('wakes the demon once for everyone in the underworld, and tells whoever comes in', async () => {
    const a = await connect('Gül');
    const b = await connect('Hakan');
    const c = await connect('Irmak');
    await Promise.all([a, b, c].map((x) => x.next('welcome')));
    say(a, at('underworld'));
    say(b, at('underworld'));
    say(c, at('city'));
    await Promise.all([a, b, c].map((x) => x.next('peers')));

    // Only from the underworld.
    c.ws.send(JSON.stringify({ t: 'wake', k: 'demon' }));
    a.ws.send(JSON.stringify({ t: 'wake', k: 'demon' }));
    expect(await a.next('woke')).toMatchObject({ k: 'demon' });
    expect(((await b.next('woke')) as { ago: number }).ago).toBeLessThan(500);
    await settle();
    expect(c.inbox.some((m) => m.t === 'woke')).toBe(false);

    // Woken again while it is going on: the same one.
    await settle();
    b.ws.send(JSON.stringify({ t: 'wake', k: 'demon' }));
    expect(((await b.next('woke')) as { ago: number }).ago).toBeGreaterThanOrEqual(50);

    say(c, at('underworld'));
    const seen = (await c.next('peers')) as { woke?: { demon?: number } };
    expect(seen.woke?.demon).toBeGreaterThanOrEqual(50);

    // Everyone gone from there: it is over.
    [a, b].forEach((x) => say(x, at('city')));
    say(c, at('city'));
    await Promise.all([a, b, c].map((x) => x.next('peers')));
    say(a, at('underworld'));
    expect(((await a.next('peers')) as { woke?: unknown }).woke).toBeUndefined();
    [a, b, c].forEach((x) => x.ws.close());
  });
});

describe('telling the owner who came in', () => {
  it('writes one mail for everyone who came in during the wait', () => {
    expect(joinMail(['Ayşe'], 3)).toEqual({ subject: '7 Gates: Ayşe katıldı', text: "Ayşe 7 Gates'e katıldı.\nŞu an dünyada 3 kişi var.\n\nhttps://7gates.cihataykas.com\n" });
    expect(joinMail(['Ayşe', 'Can'], 2).text.startsWith("Ayşe ve Can 7 Gates'e katıldı.")).toBe(true);
    const many = joinMail(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], 7);
    expect(many.subject).toBe('7 Gates: 7 kişi katıldı');
    expect(many.text.startsWith("a1, a2, a3, a4, a5 ve 2 kişi daha 7 Gates'e katıldı.")).toBe(true);
  });

  it('puts each visitor down once a day, and sends what has gathered when the wait is over', async () => {
    const ns = (env as unknown as Env).ROOM;
    const room = ns.get(ns.idFromName('world'));
    await runDurableObjectAlarm(room); // whatever the tests before left waiting
    const key = newKey();
    const a = await connect('Zeynep', key);
    await a.next('welcome');
    a.ws.close();
    const again = await connect('Zeynep', key); // a reconnect: not a new visitor
    await again.next('welcome');
    const b = await connect('Yusuf');
    await b.next('welcome');
    type Book = { ids: string[]; mails: number; pending: string[] };
    const before = await runInDurableObject(room, async (_, state) => ({
      book: await state.storage.get<Book>('notes'),
      alarm: await state.storage.getAlarm(),
    }));
    expect(before.book?.pending).toEqual(['Zeynep', 'Yusuf']);
    expect(before.alarm).not.toBeNull();
    expect(await runDurableObjectAlarm(room)).toBe(true);
    const after = await runInDurableObject(room, (_, state) => state.storage.get<Book>('notes'));
    expect(after?.pending).toEqual([]);
    expect(after?.mails).toBe((before.book?.mails ?? 0) + 1);
    // Zeynep again, the same day: nothing new to tell
    const third = await connect('Zeynep', key);
    await third.next('welcome');
    expect((await runInDurableObject(room, (_, state) => state.storage.get<Book>('notes')))?.pending).toEqual([]);
    [again, b, third].forEach((x) => x.ws.close());
  });
});
