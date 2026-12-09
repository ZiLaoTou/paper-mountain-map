"""Serve the same static files locally as on Sites. No inference proxy."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __name__ == "__main__":
    root = Path(__file__).resolve().parent / "web/dist"
    handler = partial(SimpleHTTPRequestHandler, directory=root)
    with ThreadingHTTPServer(("127.0.0.1",8791), handler) as server:
        print("论文山脉 http://127.0.0.1:8791",flush=True)
        server.serve_forever()
