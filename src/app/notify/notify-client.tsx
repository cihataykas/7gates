'use client';

import { useState, type FormEvent } from 'react';
import styles from './notify.module.scss';

// The world's server (worker/). Read here, not from world/net, which would bring the whole world along.
const SERVER = process.env.NEXT_PUBLIC_WORLD_SERVER ?? '';

const ERRORS: Record<string, string> = {
  push_off: 'Sunucuda PUSH_KEY ayarlı değil.',
  wrong_key: 'Anahtar yanlış.',
  denied: 'Bu site için bildirim izni kapalı. Adres çubuğundaki site ayarlarından açıp yeniden dene.',
  unsupported: 'Bu tarayıcı bildirimleri desteklemiyor.',
  not_sent: 'Abonelik kaydedildi ama deneme bildirimi gönderilemedi. Yeniden dene.',
};

async function call(init?: RequestInit) {
  const response = await fetch(`${SERVER}/v1/push`, init);
  const body = (await response.json()) as { key?: string; ok?: boolean; error?: string };
  if (!response.ok) throw new Error(body.error);
  return body;
}

function bytes(base64Url: string) {
  return Uint8Array.from(atob(base64Url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

async function subscribe(ownerKey: string) {
  if (!SERVER || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('unsupported');
  // Asked first, while the click still counts as one.
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const { key } = await call();
  const applicationServerKey = bytes(key!);
  await navigator.serviceWorker.register('/notify-sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  // One made with another server key can't be used with this one.
  const old = await pushManager.getSubscription();
  const oldKey = old?.options.applicationServerKey;
  if (old && (!oldKey || String(new Uint8Array(oldKey)) !== String(applicationServerKey))) await old.unsubscribe();
  const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  const { ok } = await call({
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription),
  });
  if (!ok) throw new Error('not_sent');
}

export default function NotifyClient() {
  const [key, setKey] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'on'>('idle');
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('busy');
    setError('');
    try {
      await subscribe(key.trim());
      setKey('');
      setState('on');
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setError(ERRORS[code] ?? `Olmadı: ${code || 'bilinmeyen hata'}`);
      setState('idle');
    }
  };

  return (
    <main className={`${styles.page} ph-no-capture`} lang="tr">
      <h1>7 Gates bildirimleri</h1>
      <p>Biri dünyaya girdiği anda bu tarayıcıya bildirim gelir. Sayfanın açık kalması gerekmez, tarayıcının çalışıyor olması yeter.</p>
      <form onSubmit={submit}>
        <label htmlFor="key">Sahip anahtarı</label>
        <input id="key" type="password" autoComplete="current-password" required value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" disabled={state === 'busy'}>
          {state === 'busy' ? 'Açılıyor…' : 'Bildirimleri aç'}
        </button>
      </form>
      <p role="status">{state === 'on' ? 'Açık. Deneme bildirimi şimdi gelmeli.' : error}</p>
    </main>
  );
}
