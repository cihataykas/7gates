'use client';

import { useEffect, useRef, useState } from 'react';
import { nameTag } from '../scene/controls';
import { genesis, genesisSince, GENESIS } from '../scene/genesis';
import { usePlayer } from '../scene/player';
import ChatUi from './chat-ui';
import { connect, SERVER, useNet } from './connection';
import { useMuted } from './mute';
import { peerTags } from './presence';

// Opens the line to the other travelers once the visitor has a name and the world has made itself, and puts their
// names over their wanderers (each realm draws the wanderers themselves; see peers-view.tsx), and lets them talk.
export default function WorldNet() {
  const name = usePlayer((s) => s.name);
  const named = usePlayer((s) => s.named);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!SERVER || ready) return;
    const t = window.setInterval(() => {
      const since = genesisSince();
      if (genesis.mode === 'run' && (genesis.done || (since !== null && since > GENESIS.skip * 0.5))) setReady(true);
    }, 400);
    return () => clearInterval(t);
  }, [ready]);

  useEffect(() => {
    if (!ready || !named || !name) return;
    return connect(name);
  }, [ready, named, name]);

  return (
    <>
      <PeerTags />
      <ChatUi />
    </>
  );
}

const ROW = 24; // CSS px one name rises to clear another
const GAP = 4; // CSS px kept between names side by side

// The other travelers' names. Where names would overlap (travelers standing together), the ones further back rise
// above the others, the visitor's own staying put. Clicking a name mutes or unmutes that traveler.
function PeerTags() {
  const list = useNet((s) => s.list);
  const muted = useMuted((s) => s.ids);
  const toggle = useMuted((s) => s.toggle);
  const refs = useRef(new Map<string, HTMLElement>());

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const W = window.innerWidth / 2;
      const H = window.innerHeight / 2;

      // Taken space: the visitor's own name first, then the nearest travelers' (lowest on screen) upward.
      const taken: { l: number; r: number; t: number; b: number }[] = [];
      const own = document.querySelector<HTMLElement>('.name-tag:not(.name-tag--peer)');
      if (nameTag.visible && own) {
        const x = W + nameTag.x;
        const b = H - nameTag.y;
        taken.push({ l: x - own.offsetWidth / 2, r: x + own.offsetWidth / 2, t: b - ROW, b });
      }
      const shown: [string, HTMLElement, NonNullable<ReturnType<typeof peerTags.get>>][] = [];
      refs.current.forEach((el, id) => {
        const p = peerTags.get(id);
        const visible = !!p && now - p.at < 120;
        if (el.dataset.visible !== String(visible)) el.dataset.visible = String(visible);
        if (p && visible) shown.push([id, el, p]);
      });
      shown.sort((a, b) => a[2].y - b[2].y);
      for (const [, el, p] of shown) {
        const x = W + p.x;
        const half = el.offsetWidth / 2 + GAP;
        let b = H - p.y;
        for (let i = 0; i < 8 && taken.some((o) => x - half < o.r && x + half > o.l && b - ROW < o.b && b > o.t); i++) b -= ROW;
        taken.push({ l: x - half, r: x + half, t: b - ROW, b });
        // Eased, so a name slides up or down rather than jumping.
        p.lift += (H - p.y - b - p.lift) * Math.min(1, dt * 14);
        el.style.transform = `translate(${Math.round(x)}px, ${Math.round(H - p.y - p.lift)}px) translate(-50%, -100%)`;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      {list.map((p) => {
        const off = muted.includes(p.id);
        return (
          <button
            key={p.id}
            type="button"
            ref={(el) => {
              if (el) refs.current.set(p.id, el);
              else {
                refs.current.delete(p.id);
                peerTags.delete(p.id);
              }
            }}
            className="name-tag name-tag--peer"
            data-visible="false"
            data-muted={off}
            title={off ? `Unmute ${p.name}` : `Mute ${p.name}`}
            aria-label={off ? `Unmute ${p.name}` : `Mute ${p.name}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              toggle(p.id);
            }}
          >
            {p.name}
          </button>
        );
      })}
    </>
  );
}
