import { PROTOCOL, type ServerMessage } from '../world/net/protocol';

// Read here, not from world/net/connection, which would bring the whole world along.
const SERVER = process.env.NEXT_PUBLIC_WORLD_SERVER ?? '';
const KEY_STORAGE = '7gates.notify.key';
const PING_EVERY = 25; // s

export type Watch = { online: boolean; people: number };

// The same key on every visit, so the server's join mail counts this page as one visitor at most once a day.
function watcherKey() {
  let key = localStorage.getItem(KEY_STORAGE);
  if (!key) {
    key = crypto.randomUUID();
    localStorage.setItem(KEY_STORAGE, key);
  }
  return key;
}

// Listens to the world without going into it: a line that never tells where it is, so nobody sees it and it is in no
// headcount. `came` is called when there are more people than before; who they are is told only to those in the world.
export function watch(changed: (now: Watch) => void, came: (more: number, people: number) => void) {
  let ws: WebSocket | null = null;
  let people = 0;
  let known = false;
  let waiting = false; // for the answer to the last ping
  let retry = 0;
  let timer = 0;

  const drop = () => {
    const old = ws;
    ws = null;
    old?.close();
  };

  const again = () => {
    changed({ online: false, people });
    timer = window.setTimeout(open, Math.min(30, 2 ** retry) * 1000);
    retry += 1;
  };

  function open() {
    const url = new URL('/v1/world', SERVER);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('v', String(PROTOCOL));
    url.searchParams.set('name', 'Bildirim');
    url.searchParams.set('key', watcherKey());
    const socket = new WebSocket(url);
    ws = socket;
    waiting = false;
    socket.onmessage = (e) => {
      if (ws !== socket) return;
      waiting = false;
      if (typeof e.data !== 'string' || e.data === 'pong') return;
      const m = JSON.parse(e.data) as ServerMessage;
      if (m.t !== 'welcome' && m.t !== 'counts') return;
      retry = 0;
      const total = Object.values(m.counts).reduce((sum, n) => sum + n, 0);
      if (known && total > people) came(total - people, total);
      known = true;
      people = total;
      changed({ online: true, people });
    };
    socket.onclose = (e) => {
      if (ws !== socket) return;
      ws = null;
      // This page opened in another tab has taken over: one of them is enough.
      if (e.code === 4000) changed({ online: false, people });
      else again();
    };
  }

  // Keeps the line open in a hidden tab, and finds out when it has died without a word (the computer was asleep).
  const ping = window.setInterval(() => {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (waiting) {
      drop();
      again();
      return;
    }
    waiting = true;
    ws.send('ping');
  }, PING_EVERY * 1000);

  open();
  return () => {
    clearInterval(ping);
    clearTimeout(timer);
    drop();
  };
}
