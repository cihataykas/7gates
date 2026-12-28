// Shows the notification when someone comes into the world (pushed by worker/, see src/app/notify). It handles nothing
// else: the site's own requests never pass through it.
self.addEventListener('push', (event) => {
  let note = {};
  try {
    note = event.data.json();
  } catch {}
  event.waitUntil(self.registration.showNotification(note.title || '7 Gates', { body: note.body || '', icon: '/icon.png' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});
