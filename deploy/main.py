#!/usr/bin/env python3
# Serveur statique pour La Boucle : Le Cortège — en-têtes sécurité + CSP compatible Meshopt/WASM et textures blob:
import os, mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SITE_ROOT = os.environ.get("SITE_ROOT", "/site")
PORT = int(os.environ.get("PORT", "8080"))

MIME = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".mp3": "audio/mpeg",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}

CSP = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval'; "
    "script-src-elem 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "connect-src 'self' blob: data:; "
    "media-src 'self' blob: data:; "
    "worker-src 'self' blob:; "
    "object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'"
)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _send(self, code, body, ctype, head_only=False, cache="public, max-age=3600"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def do_GET(self):
        self._serve(False)

    def do_HEAD(self):
        self._serve(True)

    def _serve(self, head_only):
        if self.path == "/health" or self.path.startswith("/health?"):
            self._send(200, b"ok", "text/plain; charset=utf-8", head_only, "no-store")
            return
        rel = self.path.split("?", 1)[0].lstrip("/") or "index.html"
        full = os.path.normpath(os.path.join(SITE_ROOT, rel))
        if not full.startswith(os.path.normpath(SITE_ROOT) + os.sep) and full != os.path.normpath(SITE_ROOT):
            self._send(403, b"forbidden", "text/plain", head_only)
            return
        if os.path.isdir(full):
            full = os.path.join(full, "index.html")
        if not os.path.isfile(full):
            self._send(404, b"not found", "text/plain", head_only)
            return
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext, mimetypes.guess_type(full)[0] or "application/octet-stream")
        cache = "no-cache" if ext in (".html", ".js", ".css") else "public, max-age=86400"
        try:
            with open(full, "rb") as f:
                body = f.read()
        except OSError:
            self._send(500, b"read error", "text/plain", head_only)
            return
        self._send(200, body, ctype, head_only, cache)

if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
