import { telegramInbox } from "./telegram.mjs";
import { assets } from "./assets.mjs";

const types = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  png: "image/png", webp: "image/webp", woff2: "font/woff2",
  csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8"
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/telegram/")) return telegramInbox(request, env, pathname.slice(14));
    if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405 });
    const file = pathname === "/" ? "/index.html" : pathname;
    if (!Object.hasOwn(assets, file)) return new Response("Page not found", { status: 404 });
    const mime = types[file.split(".").at(-1)] || "application/octet-stream";
    const content = request.method === "HEAD" ? null :
      new Blob([Uint8Array.from(atob(assets[file]), character => character.charCodeAt(0))]).stream()
        .pipeThrough(new DecompressionStream("gzip"));
    return new Response(content, {
      headers: { "Content-Type": mime, "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff" }
    });
  }
};
