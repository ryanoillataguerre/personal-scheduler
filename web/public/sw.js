// The part of Dayloop that runs when the app is closed: it shows a
// notification when the server sends one, and opens the right page on a tap.
// It keeps nothing for offline use, so an update is never held back by it.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // Not one of ours. Browsers expect something to be shown all the same.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Dayloop", {
      body: message.body || "",
      // One about the same thing takes the place of the last.
      tag: message.tag,
      icon: "/icon-512.png",
      data: { url: message.url || "/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever a page of this app.
  const asked = new URL(event.notification.data?.url || "/", self.location.origin);
  const url = asked.origin === self.location.origin ? asked.href : self.location.origin;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      // navigate() is refused for a page this worker does not control yet.
      return open.navigate(url).catch(() => self.clients.openWindow(url));
    })()
  );
});
