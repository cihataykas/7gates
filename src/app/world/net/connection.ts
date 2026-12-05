import { create } from 'zustand';
import { pluck, voice } from '../audio/sfx';
import { coffeeNow } from '../scene/coffee';
import { useChat } from './chat';
import * as events from './events';
import { isMuted } from './mute';
import { presence } from './presence';
import { PROTOCOL, STATE_HZ, type NetRealm, type NetState, type Peer, type ServerMessage } from './protocol';

// The visitor's line to the world's server (worker/): one WebSocket, opened once the world has made itself, kept
// open (reconnecting with a growing pause), carrying the visitor's presence out and the others' in.
// With no server configured (NEXT_PUBLIC_WORLD_SERVER) none of this runs and the world is a single traveler's.

export const SERVER = process.env.NEXT_PUBLIC_WORLD_SERVER ?? '';

const KEY_STORAGE = 'cihataykas.world.key';
const PING_EVERY = 25; // s: keeps the line open through proxies (answered without waking the server)
const KEEP = 2; // s of a peer's states to keep for drawing them smoothly

export type Status = 'off' | 'connecting' | 'online' | 'offline';

// A peer's states as they arrived (t: seconds, the page's clock), for drawing them a little in the past.
export type Track = { id: string; name: string; states: { t: number; s: NetState }[] };

// The peers the visitor can see (their realm, and from the sky world the islands too), by id. Changed in place; the store below says when someone comes or goes.
export const peers = new Map<string, Track>();

type NetStore = {
  status: Status;
  me: { id: string; name: string } | null;
  counts: Partial<Record<NetRealm, number>>;
  // Who is here, for the name tags (id and name; positions are in `peers`).
  list: { id: string; name: string }[];
};

export const useNet = create<NetStore>()(() => ({ status: 'off', me: null, counts: {}, list: [] }));

const clock = () => performance.now() / 1000;

function refreshList() {
  useNet.setState({ list: Array.from(peers.values(), (p) => ({ id: p.id, name: p.name })) });
}

function track(p: Peer) {
  const t = peers.get(p.id) ?? { id: p.id, name: p.name, states: [] };
  t.name = p.name;
  t.states.push({ t: clock(), s: p.s });
  peers.set(p.id, t);
}

function receive(m: ServerMessage) {
  switch (m.t) {
    case 'welcome':
      useNet.setState({ status: 'online', me: { id: m.id, name: m.name }, counts: m.counts });
      return;
    case 'peers':
      peers.clear();
      m.peers.forEach(track);
      refreshList();
      events.entered(m.woke);
      return;
    case 'join':
      peers.delete(m.peer.id);
      track(m.peer);
      refreshList();
      // Someone has come (here, not just onto an island seen from the sky): a soft high note.
      if (m.peer.s.m !== 'away' && m.peer.s.r === presence.realm) pluck(14, 0.022);
      return;
    case 'state': {
      const p = peers.get(m.id);
      if (!p) return;
      const now = clock();
      // After a pause (they stood still, so nothing came), the move starts from where they stood one beat ago,
      // not from when they stopped.
      const last = p.states[p.states.length - 1];
      if (last && now - last.t > 2 / STATE_HZ) p.states.push({ t: now - 1 / STATE_HZ, s: last.s });
      p.states.push({ t: now, s: m.s });
      while (p.states.length > 2 && now - p.states[1].t > KEEP) p.states.shift();
      return;
    }
    case 'gone': {
      const p = peers.get(m.id);
      if (!p) return;
      peers.delete(m.id);
      refreshList();
      if (p.states[p.states.length - 1]?.s.r === presence.realm) pluck(9, 0.016);
      return;
    }
    case 'counts':
      useNet.setState({ counts: m.counts });
      return;
    case 'said': {
      const self = m.id === useNet.getState().me?.id;
      useChat.getState().add({ id: m.id, name: m.name, text: m.text, self });
      if (!self && !isMuted(m.id)) voice();
      return;
    }
    case 'woke':
      events.heard(m.k, m.ago);
  }
}

// The visitor's private key: says "the same visitor again" on a reconnect. One per tab, so two tabs are two visitors.
function privateKey() {
  try {
    const kept = sessionStorage.getItem(KEY_STORAGE);
    if (kept) return kept;
  } catch {
    // Fall through to a fresh one.
  }
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = btoa(String.fromCharCode(...Array.from(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  try {
    sessionStorage.setItem(KEY_STORAGE, key);
  } catch {
    // This visit only.
  }
  return key;
}

// Says a line in the visitor's realm (heard there once the server passes it back). False if there is no line open.
let speak: ((text: string) => boolean) | null = null;
export function say(text: string) {
  return speak ? speak(text) : false;
}

const same = (a: NetState, b: NetState) =>
  a.r === b.r &&
  a.d === b.d &&
  a.m === b.m &&
  a.f === b.f &&
  a.o === b.o &&
  a.c === b.c &&
  Math.abs((a.v ?? 0) - (b.v ?? 0)) < 0.02 &&
  Math.abs(a.x - b.x) < 0.5 &&
  Math.abs(a.y - b.y) < 0.5;

// Opens the line for a named visitor; returns how to close it. Safe to call once per page.
export function connect(name: string) {
  if (!SERVER) return () => {};
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let retryTimer = 0;
  let frame = 0;
  let sent: NetState | null = null;
  let sentAt = 0;

  const open = () => {
    if (closed) return;
    useNet.setState({ status: 'connecting' });
    const url = new URL('/v1/world', SERVER);
    url.protocol = url.protocol === 'https:' ? 'wss:' : url.protocol === 'http:' ? 'ws:' : url.protocol;
    url.searchParams.set('v', String(PROTOCOL));
    url.searchParams.set('name', name);
    url.searchParams.set('key', privateKey());
    const socket = new WebSocket(url);
    ws = socket;
    socket.onopen = () => {
      retry = 0;
      sent = null;
    };
    socket.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      try {
        receive(JSON.parse(e.data) as ServerMessage);
      } catch {
        // Not ours.
      }
    };
    socket.onclose = (e) => {
      if (ws !== socket) return;
      ws = null;
      peers.clear();
      refreshList();
      // Another tab of this visitor took over: let it be.
      if (closed || e.code === 4000) {
        useNet.setState({ status: 'off', me: null });
        return;
      }
      useNet.setState({ status: 'offline' });
      const wait = Math.min(30, 2 ** retry) * (0.75 + Math.random() * 0.5);
      retry += 1;
      retryTimer = window.setTimeout(open, wait * 1000);
    };
  };

  const send = (s: NetState) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ t: 'state', s }));
    sent = s;
    sentAt = clock();
  };

  const now = (): NetState => {
    const s: NetState = {
      r: presence.realm,
      x: Math.round(presence.x * 10) / 10,
      y: Math.round(presence.y * 10) / 10,
      d: presence.dir,
      m: presence.mode,
      f: presence.form,
    };
    if (presence.room) s.o = presence.room;
    const c = coffeeNow();
    if (c && (s.m === 'walk' || s.m === 'sit')) s.c = c;
    if (s.m === 'caught') s.v = Math.round(presence.along * 100) / 100;
    return s;
  };

  // Out: the presence, whenever it has changed, at most STATE_HZ times a second.
  const tick = () => {
    frame = requestAnimationFrame(tick);
    const t = clock();
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (t - sentAt < 1 / STATE_HZ) return;
    const s = now();
    if (!sent || !same(s, sent)) send(s);
  };

  // A hidden tab stops drawing (and so stops telling): the others keep seeing them where they last were, for as long
  // as the line is open. Coming back, where they are is told again at once.
  const visibility = () => {
    if (document.visibilityState === 'visible') sent = null;
  };

  // The ping runs on a timer, not the frame loop, so the line stays open while the tab is hidden (browsers slow
  // hidden tabs' timers to about once a minute, still well inside what keeps a socket alive).
  const ping = window.setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send('ping');
  }, PING_EVERY * 1000);

  speak = (text) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ t: 'say', text }));
    return true;
  };
  events.line((k) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ t: 'wake', k }));
    return true;
  });

  open();
  frame = requestAnimationFrame(tick);
  document.addEventListener('visibilitychange', visibility);
  return () => {
    closed = true;
    speak = null;
    events.line(null);
    cancelAnimationFrame(frame);
    clearInterval(ping);
    clearTimeout(retryTimer);
    document.removeEventListener('visibilitychange', visibility);
    ws?.close(1000, 'bye');
    ws = null;
    peers.clear();
    useNet.setState({ status: 'off', me: null, list: [], counts: {} });
  };
}

// Where a peer is to be drawn now: their states replayed DELAY behind, eased between the two around that moment
// (held at the latest once past it). A jump (another realm, another mode, a long way at once) is taken at once.
const DELAY = 0.18;
export function sample(p: Track, t = clock()): NetState | null {
  const st = p.states;
  if (!st.length) return null;
  const at = t - DELAY;
  if (at <= st[0].t) return st[0].s;
  let i = st.length - 1;
  while (i > 0 && st[i].t > at) i--;
  const a = st[i];
  const b = st[i + 1];
  if (!b) return a.s;
  const k = Math.min(1, Math.max(0, (at - a.t) / Math.max(1e-3, b.t - a.t)));
  if (a.s.r !== b.s.r || a.s.m !== b.s.m || Math.hypot(b.s.x - a.s.x, b.s.y - a.s.y) > 400) return a.s;
  return { ...b.s, x: a.s.x + (b.s.x - a.s.x) * k, y: a.s.y + (b.s.y - a.s.y) * k, d: k < 0.5 ? a.s.d : b.s.d };
}
