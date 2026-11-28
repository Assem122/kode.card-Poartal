"""
The HTTP front of the photo-prep service.

Deliberately the standard library and nothing else. A web framework would add dependencies to a
service whose whole job is two routes, and this one is never exposed to the internet: it listens
on the compose network only, and the portal is the only thing that calls it.

Requests are handled one at a time behind a lock. The model is not safe to run from two threads at
once, and the work is CPU-bound anyway, so queuing is both correct and no slower.
"""
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import photo_prep

PORT = int(os.environ.get('PORT', 8081))
MAX_BYTES = int(os.environ.get('PHOTO_PREP_MAX_BYTES', 64 * 1024 * 1024))
LOCK = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):  # one line per request, in the portal's shape
        print(json.dumps({'service': 'photo-prep', 'msg': fmt % args, 'time': time.time()}), flush=True)

    def send_json(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == '/health':
            return self.send_json(200, {'status': 'ok', 'service': 'photo-prep'})
        self.send_json(404, {'error': 'Not found'})

    def do_POST(self):
        if self.path not in ('/check', '/prepare'):
            return self.send_json(404, {'error': 'Not found'})
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0:
            return self.send_json(400, {'error': 'Send the image as the request body.'})
        if length > MAX_BYTES:
            return self.send_json(413, {'error': 'That image is too large.'})
        data = self.rfile.read(length)
        started = time.time()
        try:
            with LOCK:
                if self.path == '/check':
                    result = photo_prep.check(data)
                    result['ms'] = round((time.time() - started) * 1000)
                    return self.send_json(200, result)
                image, meta = photo_prep.prepare(data)
        except ValueError as error:
            return self.send_json(422, {'error': str(error)})
        except Exception as error:  # noqa: BLE001 - the portal needs a reason, whatever broke
            self.log_message('prepare failed: %s', error)
            return self.send_json(500, {'error': 'The photo could not be prepared.'})

        self.send_response(200)
        self.send_header('Content-Type', 'image/jpeg')
        self.send_header('Content-Length', str(len(image)))
        self.send_header('X-Photo-Meta', json.dumps(meta))
        self.end_headers()
        self.wfile.write(image)


if __name__ == '__main__':
    print(json.dumps({'service': 'photo-prep', 'msg': f'listening on {PORT}'}), flush=True)
    ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()
