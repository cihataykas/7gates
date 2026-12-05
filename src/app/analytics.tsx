'use client';

import { useEffect } from 'react';

// PostHog for cihataykas.com and 7 Gates (7gates.cihataykas.com): EU, cookieless (memory persistence), no session
// recordings, no person profiles — the same setup as talktofit.app. The library is loaded after the first touch, key
// or scroll, or once the page has been still for a while, so it never competes with the page loading. Requests go
// through cihataykas.com/ph (functions/ph/[[path]].js), so blockers that drop posthog.com don't lose them.
// Only on the real domains (or when asked for with localStorage 'cihataykas-ph-debug' = '1'), so local runs and
// previews never count.

// Each site counts in a project of its own (PostHog: Project settings → Project token; public, safe in page code).
const KEYS: Record<string, string> = {
  'cihataykas.com': 'phc_zmK7x85rMNcGseEPV3LBuy3rGURQcpg7k8mmH2xCUtBn',
  '7gates': 'phc_CuVzEZDSYTRFY2dyMVFXW5otSAXa3LSKpQcPFDTuqVdt',
};
const HOST = 'https://cihataykas.com/ph';

type Props = Record<string, unknown>;
type PostHog = { __loaded?: boolean; capture: (event: string, props?: Props) => void; register: (props: Props) => void; init: (key: string, options: Props) => void };

let queue: [string, Props][] = [];
let started = false;

function site(): string | null {
  const host = window.location.hostname;
  let debug = false;
  try {
    debug = window.localStorage.getItem('cihataykas-ph-debug') === '1';
  } catch {}
  if (host === '7gates.cihataykas.com') return '7gates';
  if (host === 'cihataykas.com' || host === 'www.cihataykas.com') return 'cihataykas.com';
  if (debug) return host.startsWith('7gates') || window.location.pathname.startsWith('/7gates') ? '7gates' : 'cihataykas.com';
  return null;
}

const posthog = () => (window as unknown as { posthog?: PostHog }).posthog;

// An event of ours: sent now if the library is there, else when it is.
export function track(event: string, props: Props = {}) {
  if (typeof window === 'undefined' || !site()) return;
  const ph = posthog();
  if (ph?.__loaded) ph.capture(event, props);
  else queue.push([event, props]);
}

function load() {
  const name = site();
  if (started || !name) return;
  started = true;
  const script = document.createElement('script');
  script.async = true;
  script.src = `${HOST}/static/array.full.js`;
  script.onload = () => {
    posthog()?.init(KEYS[name], {
      api_host: HOST,
      ui_host: 'https://eu.posthog.com',
      persistence: 'memory',
      person_profiles: 'identified_only',
      disable_session_recording: true,
      capture_pageview: true,
      capture_pageleave: true,
      autocapture: true,
      loaded: (ph: PostHog) => {
        ph.register({ site: name, platform: 'web' });
        queue.forEach(([event, props]) => ph.capture(event, props));
        queue = [];
      },
    });
  };
  document.head.appendChild(script);
}

export default function Analytics() {
  useEffect(() => {
    if (!site()) return;
    const kinds = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    kinds.forEach((kind) => window.addEventListener(kind, load, { once: true, passive: true }));
    const idle = window.setTimeout(load, 8000);
    return () => {
      window.clearTimeout(idle);
      kinds.forEach((kind) => window.removeEventListener(kind, load));
    };
  }, []);
  return null;
}
