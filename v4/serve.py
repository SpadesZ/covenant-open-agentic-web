"""Local three-origin preview: main site, air site and clinic site on separate loopback ports.

Each origin serves v4/public/<site>/ at its root, with CORS for cross-origin agent artifacts and the CSP the
runtime's coded-tool sandbox requires. Loopback only. Usage: python v4/serve.py
"""
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PUBLIC = Path(__file__).resolve().parent / "public"
SITES = {"main": 8821, "air": 8822, "clinic": 8823, "library": 8824}  # library: a third tessera-pack site, for "Ask any Tessera site"
WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'"


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json"}

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.path.split("?", 1)[0].endswith("sandbox-worker.js"):
            self.send_header("Content-Security-Policy", WORKER_CSP)
        super().end_headers()

    def log_message(self, *args):
        pass


def serve(site, port):
    ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(PUBLIC / site))).serve_forever()


if __name__ == "__main__":
    for site, port in SITES.items():
        threading.Thread(target=serve, args=(site, port), daemon=True).start()
        print(f"{site}: http://127.0.0.1:{port}/", flush=True)
    threading.Event().wait()
