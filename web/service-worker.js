// Shows a small page when the site is opened without a connection. It stores
// nothing: bookings and sign-in always come from the server.

const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Offline · 1337 Interview Rooms</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, sans-serif; }
    body { display: grid; place-content: center; min-height: 90vh; padding: 24px; text-align: center; }
  </style>
</head>
<body>
  <h1>You are offline</h1>
  <p>You need internet to see or book the room.</p>
  <p><a href="">Try again</a></p>
</body>
</html>`;

const PAGE_PATHS = ['/', '/staff'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// Only the site's own pages are handled. The browser loads everything else as
// usual, including /api and the 42 sign-in redirects.
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.mode !== 'navigate' || !PAGE_PATHS.includes(new URL(request.url).pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(OFFLINE_PAGE, {
    status: 503,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  })));
});

// A reminder opens the site, or returns to it when it is already open.
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window' })
    .then(([page]) => page ? page.focus() : self.clients.openWindow('/')));
});
