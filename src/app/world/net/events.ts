import type { NetEvent } from './protocol';

// What is going on in the visitor's realm for everyone there (see EVENTS in protocol.ts): when each began, in the
// page's clock (seconds, performance.now). The connection fills it as the room tells it; a realm reads it to play the
// event from that moment, and wakes one with `wake`. With no line open, waking it just begins it here, as alone.

const began = new Map<NetEvent, number>();
let send: ((k: NetEvent) => boolean) | null = null;

const clock = () => performance.now() / 1000;

// When it began (page seconds), or null if it is not going on.
export const since = (k: NetEvent) => began.get(k) ?? null;

// Wakes it: begins here at once, and the room makes it everyone's (it may say it began a little earlier).
export function wake(k: NetEvent) {
  if (!began.has(k)) began.set(k, clock());
  send?.(k);
}

// From the connection: the room says it began `ago` ms ago; or, entering a realm, what is going on there.
export function heard(k: NetEvent, ago: number) {
  began.set(k, clock() - ago / 1000);
}
export function entered(woke: Partial<Record<NetEvent, number>> | undefined) {
  began.clear();
  if (woke) for (const [k, ago] of Object.entries(woke) as [NetEvent, number][]) heard(k, ago);
}
// Over (the realm is left, or the event has been played out here).
export const end = (k: NetEvent) => began.delete(k);

export function line(fn: ((k: NetEvent) => boolean) | null) {
  send = fn;
}
