"""Internal, read-only VBPL lookup for the ingestion service."""

import asyncio
import atexit
import hmac
import json
import logging
import os
import select
from concurrent.futures import wait
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import BoundedSemaphore, Thread

from src.search_client import TitleSearch


class SearchHandler(BaseHTTPRequestHandler):
    timeout = 5
    slots = BoundedSemaphore(2)

    def do_POST(self):
        if not self.path.startswith("/search/"):
            return self.send_error(404)
        key = self.headers.get("X-Internal-Key", "").encode()
        if not key or not hmac.compare_digest(key, self.server.internal_key):
            return self.send_error(403)
        try:
            number = int(self.path.removeprefix("/search/"))
            if not 1 <= number <= 1000:
                return self.send_error(400)
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 800:
                return self.send_error(400)
            keyword = self.rfile.read(size).decode().strip()
            if not 1 <= len(keyword) <= 200 or not keyword.isprintable():
                return self.send_error(400)
        except ValueError:
            return self.send_error(400)
        if not self.slots.acquire(timeout=0.3):
            return self.send_error(503)
        try:
            task = asyncio.run_coroutine_threadsafe(
                asyncio.wait_for(self.server.search.search(keyword, number), timeout=40),
                self.server.loop,
            )
            while not wait([task], timeout=0.15).done:
                # Ingestion closes its HTTP request when the user changes keyword or leaves.
                if select.select([self.connection], [], [], 0)[0]:
                    task.cancel()
                    return
            data = json.dumps(task.result()).encode()
        except Exception as exc:
            logging.warning("VBPL search failed: %s", exc)
            return self.send_error(502)
        finally:
            self.slots.release()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def start_search_server(key: str):
    host = os.environ.get("CRAWLER_SEARCH_HOST", "127.0.0.1")
    server = ThreadingHTTPServer((host, 8091), SearchHandler)
    server.internal_key = key.encode()
    server.search = TitleSearch()
    server.loop = asyncio.new_event_loop()
    Thread(target=server.loop.run_forever, daemon=True).start()

    async def warm_up():
        try:
            await asyncio.wait_for(server.search.prepare(), timeout=35)
        except Exception as exc:
            logging.warning("VBPL warm-up failed: %s", exc)

    asyncio.run_coroutine_threadsafe(warm_up(), server.loop)
    Thread(target=server.serve_forever, daemon=True).start()

    def close_browser():
        asyncio.run_coroutine_threadsafe(server.search.close(), server.loop).result(timeout=5)
        server.loop.call_soon_threadsafe(server.loop.stop)

    atexit.register(close_browser)
