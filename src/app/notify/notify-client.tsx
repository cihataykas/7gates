'use client';

import { useEffect, useState } from 'react';
import styles from './notify.module.scss';
import { watch, type Watch } from './watch';

function notify(title: string, body: string) {
  const note = new Notification(title, { body, icon: '/icon.png' });
  note.onclick = () => {
    window.open('/', '_blank');
    note.close();
  };
}

export default function NotifyClient() {
  const [permission, setPermission] = useState<NotificationPermission | 'unknown'>('unknown');
  const [now, setNow] = useState<Watch>({ online: false, people: 0 });

  useEffect(() => {
    if ('Notification' in window) setPermission(Notification.permission);
  }, []);

  useEffect(() => {
    if (permission !== 'granted') return;
    return watch(setNow, (more, people) => {
      notify(more === 1 ? "Biri 7 Gates'e girdi" : `${more} kişi 7 Gates'e girdi`, `Şu an dünyada ${people} kişi var.`);
    });
  }, [permission]);

  const allow = async () => {
    const answer = await Notification.requestPermission();
    setPermission(answer);
    if (answer === 'granted') notify('7 Gates', 'Bildirimler açık.');
  };

  return (
    <main className={styles.page} lang="tr">
      <h1>7 Gates bildirimleri</h1>
      <p>Bu sekme açık kaldığı sürece, biri dünyaya girdiği anda bildirim gelir. Sen dünyada görünmezsin.</p>
      {permission === 'default' && (
        <button type="button" onClick={allow}>
          Bildirimleri aç
        </button>
      )}
      <p role="status">
        {permission === 'denied' && 'Bu site için bildirim izni kapalı. Adres çubuğundaki site ayarlarından aç.'}
        {permission === 'granted' && (now.online ? `Dinliyor. Şu an dünyada ${now.people} kişi var.` : 'Bağlı değil.')}
      </p>
    </main>
  );
}
