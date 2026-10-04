/* Shows a notification and opens its path. Title fallback is BRAND_NAME in lib/brand.ts (this file cannot import it). */
self.addEventListener("push", function (event) {
  var title = "Drum Bun";
  var body = "";
  var url = "/";
  try {
    if (event.data) {
      var parsed = event.data.json();
      if (parsed && typeof parsed.title === "string") {
        title = parsed.title.slice(0, 120);
      }
      if (parsed && typeof parsed.body === "string") {
        body = parsed.body.slice(0, 240);
      }
      if (parsed && typeof parsed.url === "string" && parsed.url.charAt(0) === "/" && parsed.url.indexOf("//") !== 0) {
        url = parsed.url.slice(0, 300);
      }
    }
  } catch {
    title = "Drum Bun";
  }
  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      data: { url: url },
      icon: "/icon-192.png",
    }),
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var path = "/";
  var data = event.notification.data;
  if (data && typeof data.url === "string" && data.url.charAt(0) === "/" && data.url.indexOf("//") !== 0) {
    path = data.url;
  }
  var target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var index = 0; index < list.length; index += 1) {
        var client = list[index];
        if (client.url.indexOf(self.location.origin) !== 0) {
          continue;
        }
        if (typeof client.navigate === "function") {
          return client.navigate(target).then(function (next) {
            return (next || client).focus();
          });
        }
        return client.focus();
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(target);
      }
      return undefined;
    }),
  );
});
