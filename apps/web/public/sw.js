// Service worker voor webmeldingen, op de klantenpagina en in de handelaarsapp (/app).
// Toont een melding die de server stuurt, en opent bij een tik de stempelkaart of de kassa.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || "Uw stempelkaart";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: data.url || "/" },
    ...(data.tag ? { tag: data.tag } : {}),
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const target = new URL(url, self.location.origin);
    for (const c of all) {
      // Staat de kassa van deze zaak al open? Dan die naar voren halen in plaats van een tweede te openen.
      const open = new URL(c.url);
      if (target.pathname === "/app" && open.pathname === "/app"
          && [null, target.searchParams.get("zaak")].includes(open.searchParams.get("zaak"))) {
        c.postMessage({ type: "open-kassa" });
        return c.focus();
      }
      if (c.url === url && "focus" in c) return c.focus();
    }
    return self.clients.openWindow(url);
  })());
});
