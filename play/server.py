# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
# SPDX-License-Identifier: GPL-3.0-or-later
# Part of OpenTES3.
import http.server, socketserver, os, re, io, json, socket, threading, webbrowser
import hmac, hashlib, urllib.request, urllib.parse, urllib.error
from datetime import datetime, timezone

# Load play/.env (KEY=VALUE, # comments) WITHOUT clobbering real env vars, so the launcher
# flag can live in a git-ignored file next to this server. Env always wins over .env.
def _load_dotenv(path):
    try:
        with open(path, 'r') as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith('#') or '=' not in line:
                    continue
                k, v = line.split('=', 1)
                k, v = k.strip(), v.strip().strip('"').strip("'")
                os.environ.setdefault(k, v)
    except OSError:
        pass

_load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env'))

# OT3-774: PORT (default 8910) so a hand test runs beside the harness lanes instead of on their
# port (2026-11-18: a hand test's cleanup killed both lanes' servers). The harness sets it.
def _port():
    try:
        n = int(os.environ.get('PORT', '') or 8910)
    except ValueError:
        return 8910
    return n if 0 < n < 65536 else 8910

PORT = _port()
# Bind localhost by default. This is a LOCAL dev/harness server (never shipped: v2 serves play/ from Node or Caddy): it serves the current directory
# with directory listing and no auth, so it should not be exposed on a network. Set OPENMW_HOST=0.0.0.0
# (and firewall the port) only if you deliberately want it reachable from other machines.
HOST = os.environ.get('OPENMW_HOST', '127.0.0.1').strip() or '127.0.0.1'
# The bare site root serves the data-chooser launcher, matching the deployed site (deploy/Caddyfile
# rewrites "/" to launcher.html). ON by default: without it a fresh unzip drops the player straight
# into the game with no way to pick the demo or point at their own Morrowind.
# OPENMW_LAUNCHER=0 (env or play/.env) opts out and boots the game at "/".
LAUNCHER = os.environ.get('OPENMW_LAUNCHER', '1').strip().lower() not in ('0', 'false', 'no', '')

# --- Multiplayer gateway, on THIS origin ---------------------------------------------------
# The game page and the MP server MUST share an origin: index.html refuses to hand its session
# ticket to a gateway on a different hostname. In production the container's Caddy proxies
# these paths (deploy/Caddyfile); locally this dev server has to do the same job, or the
# launcher derives ws://127.0.0.1:8910/ws and finds nothing but a static file server.
#
# Relaying raw bytes rather than parsing and rebuilding a response handles plain HTTP and the
# WebSocket upgrade with ONE code path — and /w/<worldId> is an upgrade, so a response-parsing
# proxy would need the splice logic anyway.
MP_UPSTREAM = os.environ.get('OPENMW_MP_UPSTREAM', '127.0.0.1:8080').strip()

# --- Optional S3 backing for mwdata/, LOCAL TESTING ONLY -----------------------------------
# The operator-hosted mwdata/ path normally reads a Data Files copy off local disk. Setting
# these lets the same manifest+mount client code (play/index.html) instead pull those bytes
# through this dev server from an S3-compatible bucket (e.g. a local MinIO) — useful for
# exercising the S3 code path without standing up the per-account locker/auth flow, on a
# server that is not reachable from the internet. Credentials never reach the browser: this
# process signs each request and proxies the bytes, the same "no bucket URLs handed to a
# client" posture as the rest of this codebase (see docs/LEGAL.md — this is local dev tooling,
# not a distribution mechanism).
S3_ENDPOINT = os.environ.get('OMW_MWDATA_S3_ENDPOINT', '').strip().rstrip('/')
S3_BUCKET = os.environ.get('OMW_MWDATA_S3_BUCKET', '').strip()
S3_REGION = os.environ.get('OMW_MWDATA_S3_REGION', 'us-east-1').strip()
S3_PREFIX = os.environ.get('OMW_MWDATA_S3_PREFIX', '').strip().strip('/')
S3_ACCESS_KEY = os.environ.get('S3_ACCESS_KEY_ID', '').strip()
S3_SECRET_KEY = os.environ.get('S3_SECRET_ACCESS_KEY', '').strip()
S3_ENABLED = bool(S3_ENDPOINT and S3_BUCKET and S3_ACCESS_KEY and S3_SECRET_KEY)


def _s3_sign(method, path, query=''):
    """SigV4 header-signed GET, over a specific bucket path (object or bucket-level list)."""
    host = urllib.parse.urlparse(S3_ENDPOINT).netloc
    now = datetime.now(timezone.utc)
    amz_date = now.strftime('%Y%m%dT%H%M%SZ')
    short_date = now.strftime('%Y%m%d')
    payload_hash = hashlib.sha256(b'').hexdigest()
    headers = {'host': host, 'x-amz-content-sha256': payload_hash, 'x-amz-date': amz_date}
    signed_headers = ';'.join(sorted(headers))
    canonical_headers = ''.join('%s:%s\n' % (k, headers[k]) for k in sorted(headers))
    canonical_request = '\n'.join([method, path, query, canonical_headers, signed_headers, payload_hash])
    scope = '%s/%s/s3/aws4_request' % (short_date, S3_REGION)
    string_to_sign = '\n'.join([
        'AWS4-HMAC-SHA256', amz_date, scope,
        hashlib.sha256(canonical_request.encode()).hexdigest(),
    ])

    def hmac_sha256(key, msg):
        return hmac.new(key, msg.encode(), hashlib.sha256).digest()

    k_date = hmac_sha256(('AWS4' + S3_SECRET_KEY).encode(), short_date)
    k_region = hmac_sha256(k_date, S3_REGION)
    k_service = hmac_sha256(k_region, 's3')
    k_signing = hmac_sha256(k_service, 'aws4_request')
    signature = hmac.new(k_signing, string_to_sign.encode(), hashlib.sha256).hexdigest()
    auth = ('AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s'
            % (S3_ACCESS_KEY, scope, signed_headers, signature))
    headers['Authorization'] = auth
    url = '%s%s' % (S3_ENDPOINT, path) + ('?' + query if query else '')
    return url, headers


def _s3_key(rel_path):
    return '%s/%s' % (S3_PREFIX, rel_path) if S3_PREFIX else rel_path


def _s3_list_manifest():
    """List the bucket (under S3_PREFIX) and build the same {p, s} shape as the local walk."""
    out = []
    token = None
    while True:
        q = {'list-type': '2', 'max-keys': '1000'}
        if S3_PREFIX:
            q['prefix'] = S3_PREFIX + '/'
        if token:
            q['continuation-token'] = token
        query = urllib.parse.urlencode(sorted(q.items()))
        url, headers = _s3_sign('GET', '/%s/' % S3_BUCKET, query)
        req = urllib.request.Request(url, headers=headers, method='GET')
        with urllib.request.urlopen(req, timeout=30) as r:
            xml = r.read().decode('utf-8', 'replace')
        for m in re.finditer(r'<Contents>(.*?)</Contents>', xml, re.S):
            block = m.group(1)
            key = re.search(r'<Key>([^<]+)</Key>', block)
            size = re.search(r'<Size>([^<]+)</Size>', block)
            if not key or not size:
                continue
            rel = key.group(1)
            if S3_PREFIX:
                if not rel.startswith(S3_PREFIX + '/'):
                    continue
                rel = rel[len(S3_PREFIX) + 1:]
            if not rel or rel.endswith('/'):
                continue  # a "directory marker" object, not game data
            out.append({'p': rel, 's': int(size.group(1))})
        is_trunc = re.search(r'<IsTruncated>([^<]+)</IsTruncated>', xml)
        next_token = re.search(r'<NextContinuationToken>([^<]+)</NextContinuationToken>', xml)
        if is_trunc and is_trunc.group(1) == 'true' and next_token:
            token = next_token.group(1)
            continue
        break
    return out


def _is_gateway_path(path):
    p = path.split('?', 1)[0]
    # /w/<id> is the gameplay socket, /ws is the launcher's origin base + local direct-dial
    # fallback. /admin, /metrics, /healthz and /status are deliberately NOT forwarded.
    # /play is the gateway's sign-in page (deploy/Caddyfile @gateway), the Morrowind Online card's
    # target.
    return (p.startswith(('/w/', '/auth/', '/locker/', '/saves/', '/worlds/'))
            or p in ('/worlds', '/ws', '/saves', '/clientlog', '/play'))


# OT3-482 / OT3-648: STREAMED-DATA SHAPING FOR THE HARNESS. CDP cannot shape a dedicated worker's
# link (Network.emulateNetworkConditions on a worker target: "Not supported"), and the game's
# streamed reads are the streaming worker's. So the test server shapes them itself: with
# OPENMW_TEST_SHAPING=1 (the harness sets it; never on otherwise), GET /__test/shape?latencyMs=
# &kbps=&forMs= makes every Range read under /mwdata/ wait latencyMs before its answer and send
# its body at kbps (0 = unlimited), for forMs (0 = until changed). No parameters = off. Answers
# the current shape as JSON. 404 without the env var.
# &line=1: ONE LINE FOR EVERYTHING, as a player has: every file (engine, content files, archives, the pack) shares kbps, however many
# requests are open. Without it each request has kbps of its own, so eight at once are eight times as fast (s2221, finding 1930).
# The answer then says what the line carried since the last call: sent, and log [[epoch ms, bytes so far], ...] four times a second.
TEST_SHAPING = os.environ.get('OPENMW_TEST_SHAPING', '').strip() == '1'
_shape = {'latencyMs': 0, 'kbps': 0, 'until': 0, 'line': 0}
_line = {'free': 0.0, 'sent': 0, 'log': []}
# Same switch: GET /__test/worlds?renderer=<JSON> makes GET /worlds answer with that [renderer] policy, as the live server
# does, while no gateway is up: single player in the harness then finds its renderer the way a player's page does. No parameter = off.
# &fx=<JSON list>: with the look effects that server switches off ([fx] off).
_test_renderer = [None]
_test_fx = [None]
_shape_lock = threading.Lock()

def _shape_now():
    import time
    with _shape_lock:
        if _shape['until'] and time.time() * 1000 >= _shape['until']:
            _shape.update(latencyMs=0, kbps=0, until=0, line=0)
        return dict(_shape)

def _line_wait(n, rate):
    """n bytes go on the one line of `rate` bytes a second: wait until they are through."""
    import time
    with _shape_lock:
        now = time.monotonic()
        _line['free'] = max(_line['free'], now) + n / rate
        _line['sent'] += n
        ms = int(time.time() * 1000)
        if not _line['log'] or ms - _line['log'][-1][0] >= 250: _line['log'].append([ms, _line['sent']])
        wait = _line['free'] - now
    time.sleep(wait)

class H(http.server.SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript'}

    # OT3-293: the single-player mod manager imports ./modlib.mjs, which is BUILT from
    # server/src/modlib (`cd server && npm run build` -> server/dist/modlib.mjs), never kept in
    # play/. The image copies it next to index.html; locally it is served from the build output.
    MODLIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server', 'dist', 'modlib.mjs')

    def translate_path(self, path):
        if path.split('?', 1)[0] == '/modlib.mjs' and not os.path.exists(super().translate_path(path)):
            return self.MODLIB
        return super().translate_path(path)

    def _relay_to_gateway(self):
        """Splice this connection to the MP gateway, verbatim in both directions."""
        host, _, port = MP_UPSTREAM.partition(':')
        try:
            up = socket.create_connection((host, int(port or 8080)), timeout=10)
        except OSError as e:
            # Match what the real gateway does for a world that is down: fail the handshake
            # so the client's retry ladder can run, rather than hanging.
            self.send_error(502, 'multiplayer gateway unreachable at %s (%s)' % (MP_UPSTREAM, e))
            return
        self.close_connection = True
        try:
            head = '%s %s HTTP/1.1\r\n' % (self.command, self.path)
            # A WebSocket upgrade (/ws, /w/) must stay a bidirectional splice for its whole
            # life. A plain HTTP request must NOT: the browser sends `Connection: keep-alive`,
            # and if we forward it the gateway keeps this socket open, the splice never ends,
            # and the browser's NEXT request on that reused connection is fed straight to the
            # gateway -- which 404s every path it does not own. That is exactly what broke the
            # launcher's password sign-in: it reloads after the POST, and the reload's
            # GET /launcher.html landed on the gateway ("not found") instead of this static
            # server, so the ticket-return path never ran. Force Connection: close on non-
            # upgrade requests so the gateway closes after one response and the browser opens a
            # fresh connection for the reload, which we serve normally. (backlog 450)
            is_upgrade = 'upgrade' in self.headers.get('Connection', '').lower() \
                or bool(self.headers.get('Upgrade'))
            for k, v in self.headers.items():
                if k.lower() == 'connection' and not is_upgrade:
                    continue
                head += '%s: %s\r\n' % (k, v)
            if not is_upgrade:
                head += 'Connection: close\r\n'
            up.sendall((head + '\r\n').encode('latin-1'))
            n = int(self.headers.get('Content-Length') or 0)
            if n:
                up.sendall(self.rfile.read(n))

            down = self.connection

            def pump(src, dst):
                try:
                    while True:
                        b = src.recv(65536)
                        if not b:
                            break
                        dst.sendall(b)
                except OSError:
                    pass
                finally:
                    for s in (src, dst):
                        try:
                            s.shutdown(socket.SHUT_RDWR)
                        except OSError:
                            pass

            t = threading.Thread(target=pump, args=(up, down), daemon=True)
            t.start()
            pump(down, up)
            t.join(timeout=5)
        finally:
            try:
                up.close()
            except OSError:
                pass

    # Every verb the gateway is reached with routes through the same relay. POST matters:
    # creating or joining a private world is POST /worlds.
    def do_GET(self):
        if TEST_SHAPING and _test_renderer[0] is not None and self.path.split('?', 1)[0] == '/worlds':
            return self._test_json(dict({'worlds': [], 'renderer': _test_renderer[0]}, **({'fx': {'off': _test_fx[0]}} if _test_fx[0] else {})))
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        if TEST_SHAPING and self.path.split('?', 1)[0] == '/__test/shape':
            return self._test_shape()
        if TEST_SHAPING and self.path.split('?', 1)[0] == '/__test/worlds':
            q = urllib.parse.parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '')
            _test_renderer[0] = json.loads(q['renderer'][0]) if q.get('renderer') else None
            _test_fx[0] = json.loads(q['fx'][0]) if q.get('fx') else None
            return self._test_json({'renderer': _test_renderer[0]})
        return super().do_GET()

    def _test_shape(self):
        import time
        q = urllib.parse.parse_qs(self.path.split('?', 1)[1] if '?' in self.path else '')
        num = lambda k: max(0, int(float((q.get(k) or ['0'])[0] or 0)))
        lat, kbps, for_ms, line = num('latencyMs'), num('kbps'), num('forMs'), num('line')
        with _shape_lock:
            _shape.update(latencyMs=lat, kbps=kbps, until=(time.time() * 1000 + for_ms) if for_ms and (lat or kbps) else 0, line=1 if line and kbps else 0)
            sent, log = _line['sent'], _line['log']
            _line.update(free=0.0, sent=0, log=[])
        self._test_json(dict(_shape_now(), sent=sent, log=log))

    def copyfile(self, source, outputfile):
        shape = _shape_now() if TEST_SHAPING else None
        if not (shape and shape['line']):
            return super().copyfile(source, outputfile)
        import time
        time.sleep(shape['latencyMs'] / 1000.0)
        rate = shape['kbps'] * 1000 / 8
        while True:
            d = source.read(16384)
            if not d:
                return
            _line_wait(len(d), rate)
            outputfile.write(d)

    def _test_json(self, what):
        body = json.dumps(what).encode()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        return super().do_HEAD()

    def do_POST(self):
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        self.send_error(501, 'Unsupported method (POST)')

    def do_OPTIONS(self):
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        self.send_error(501, 'Unsupported method (OPTIONS)')

    # PUT: the locker's ownership upload. A filesystem-storage server signs its upload URLs as
    # <publicBase>/locker/blob/<token>/<key>, and publicBase is this origin, so the browser's
    # three ESM PUTs land here. Without this verb they were answered 501 and the locker wizard
    # said "Could not add: Morrowind.esm, ..." (s241, sweep 4). Caddy proxies every verb.
    def do_PUT(self):
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        self.send_error(501, 'Unsupported method (PUT)')

    def do_DELETE(self):
        if _is_gateway_path(self.path):
            return self._relay_to_gateway()
        self.send_error(501, 'Unsupported method (DELETE)')

    def send_head(self):
        # Launcher gate: ONLY the bare root serves the chooser, which is exactly what the
        # deployed edge does (deploy/Caddyfile).
        #
        # /index.html used to be rewritten too, with a query string as the escape hatch. That
        # made the gate depend on a query existing: the moment the launcher moved its boot
        # params into the FRAGMENT (fragments never reach a server), the boot URL became a
        # bare /index.html, was rewritten back to the launcher, and multiplayer looped between
        # the two forever. Production was never affected, because nginx only ever matched `/`.
        # Asking for /index.html explicitly means asking for the game.
        # The PATH decides, not the whole request line: the chooser's deep links (/?play=sp,
        # OT3-293) carry a query, and Caddy's `path /` matcher ignores it too.
        if LAUNCHER and self.path.split('?', 1)[0] == '/':
            self.path = '/launcher.html' + self.path[1:]
        # /join is launcher.html in DOOR MODE (deploy/Caddyfile @door): where a signed-in player
        # is handed the ticket, and where the game's Exit returns (index.html: /join#characters).
        # Without it every Exit to the character screen was a 404 here.
        if self.path.split('?', 1)[0] == '/join':
            self.path = '/launcher.html' + self.path[len('/join'):]
        # /import-save is play/import-save.html (deploy/Caddyfile @importsave, OT3-1063).
        if self.path.split('?', 1)[0] == '/import-save':
            self.path = '/import-save.html' + self.path[len('/import-save'):]
        # Self-host path: list whatever is actually in mwdata/ so the game page can load a real
        # "Data Files" folder copied there as-is. That lets a host ship the game data WITH the
        # server — the player just opens the page, nothing to upload and no launcher step — and
        # it removes the pre-packed .tar archives, which existed only in the maintainer's tree
        # and which no retail install could ever supply.
        if self.path.split('?', 1)[0] == '/mwdata-manifest.json':
            if S3_ENABLED:
                try:
                    out = _s3_list_manifest()
                except (urllib.error.URLError, OSError) as e:
                    self.send_error(502, 'mwdata S3 list failed: %s' % e)
                    return None
            else:
                root = os.path.join(os.getcwd(), 'mwdata')
                out = []
                for dirpath, _, names in os.walk(root):
                    for n in names:
                        if n.startswith('.') or n.endswith('.br') or n.lower().endswith('.ini'):
                            continue  # dotfiles and brotli siblings aren't game data
                        p = os.path.join(dirpath, n)
                        try:
                            out.append({'p': os.path.relpath(p, root).replace(os.sep, '/'),
                                        's': os.path.getsize(p)})
                        except OSError:
                            pass
                # OT3-2208: play/playorder/ (tools/play-order.mjs build), named as the gateway names it (net/play-order.ts).
                try:
                    with open(os.path.join('playorder', 'playorder.json')) as f:
                        ordered = json.load(f)['files']
                    for e in out:
                        o = ordered.get(e['p'])
                        if o and os.path.getsize(os.path.join('playorder', o['file'])) == o['size']:
                            e['o'] = {'f': o['file'], 's': o['size'], 'b': o['b']}
                except (OSError, ValueError, KeyError):
                    pass
            body = json.dumps(out).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            return io.BytesIO(body)
        # S3-backed mwdata/: proxy the object through, forwarding Range so StreamFS's chunked
        # reads work exactly as they do against local disk. Credentials are signed here and
        # never reach the browser.
        if S3_ENABLED and self.path.split('?', 1)[0].startswith('/mwdata/'):
            rel = urllib.parse.unquote(self.path.split('?', 1)[0][len('/mwdata/'):])
            key = _s3_key(rel)
            url, headers = _s3_sign('GET', '/%s/%s' % (S3_BUCKET, urllib.parse.quote(key)))
            rng = self.headers.get('Range')
            if rng:
                headers['Range'] = rng
            req = urllib.request.Request(url, headers=headers, method='GET')
            try:
                up = urllib.request.urlopen(req, timeout=30)
            except urllib.error.HTTPError as e:
                self.send_response(e.code)
                for h in ('Content-Range', 'Content-Length', 'Accept-Ranges', 'Content-Type'):
                    if e.headers.get(h):
                        self.send_header(h, e.headers[h])
                self.end_headers()
                return None
            except (urllib.error.URLError, OSError) as e:
                self.send_error(502, 'mwdata S3 fetch failed: %s' % e)
                return None
            self.send_response(up.status)
            for h in ('Content-Range', 'Content-Length', 'Accept-Ranges', 'ETag', 'Last-Modified'):
                if up.headers.get(h):
                    self.send_header(h, up.headers[h])
            self.send_header('Content-Type', self.guess_type(rel))
            self.end_headers()
            return up
        # HTTP Range support (python's SimpleHTTPRequestHandler has none) — required for the
        # ?stream lazy-BSA mode (emscripten FS.createLazyFile reads the archives in chunks).
        rng = self.headers.get('Range')
        path = self.translate_path(self.path.split('?', 1)[0])
        if re.match(r'/mwdata/[^/]+\.[0-9a-z]{10}\.bsa$', self.path.split('?', 1)[0]):
            path = os.path.join(os.getcwd(), 'playorder', os.path.basename(path)) # OT3-2208
        shape = _shape_now() if TEST_SHAPING and rng and self.path.startswith('/mwdata/') else None
        if shape and shape['line']: shape = None # copyfile does it, for every file
        if shape and shape['latencyMs']:
            import time
            time.sleep(shape['latencyMs'] / 1000.0)
        if rng and os.path.isfile(path):
            m = re.match(r'bytes=(\d*)-(\d*)$', rng.strip())
            if m and (m.group(1) or m.group(2)):
                size = os.path.getsize(path)
                start = int(m.group(1)) if m.group(1) else max(0, size - int(m.group(2)))
                end = int(m.group(2)) if m.group(1) and m.group(2) else size - 1
                end = min(end, size - 1)
                if start <= end:
                    f = open(path, 'rb')
                    f.seek(start)
                    st = os.fstat(f.fileno())
                    self.send_response(206)
                    # The file's version, as the gateway says it: without one the page puts no two answers together (OT3-2209).
                    self.send_header('ETag', '"%x-%x"' % (st.st_size, st.st_mtime_ns // 1000000))
                    self.send_header('Content-Type', self.guess_type(path))
                    self.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
                    self.send_header('Content-Length', str(end - start + 1))
                    self.send_header('Accept-Ranges', 'bytes')
                    self.end_headers()
                    # SimpleHTTPRequestHandler.copyfile would send to EOF; wrap to the range length
                    rate = (shape['kbps'] * 1000 / 8) if shape and shape['kbps'] else 0  # bytes/s
                    class _Ranged:
                        def __init__(self, fp, n): self.fp, self.n = fp, n
                        def read(self, sz=-1):
                            if self.n <= 0: return b''
                            sz = self.n if sz < 0 else min(sz, self.n)
                            if rate: sz = min(sz, 16384)
                            d = self.fp.read(sz); self.n -= len(d)
                            if rate and d:
                                import time
                                time.sleep(len(d) / rate)
                            return d
                        def close(self): self.fp.close()
                    return _Ranged(f, end - start + 1)
                self.send_response(416)
                self.send_header('Content-Range', 'bytes */%d' % os.path.getsize(path))
                self.end_headers()
                return None
        # Serve a precompressed sibling (<file>.br) when present, fresh, and accepted —
        # roughly halves the first-visit download of the .esm/.wasm/.data payloads.
        # (wasm-build/make_br.sh generates them; the mtime check falls back to the raw
        # file if a redeploy left a stale .br behind.)
        path = self.translate_path(self.path.split('?', 1)[0])
        br = path + '.br'
        if (not path.endswith('.br') and os.path.isfile(path) and os.path.isfile(br)
                and os.path.getmtime(br) >= os.path.getmtime(path)
                and 'br' in self.headers.get('Accept-Encoding', '')):
            try:
                f = open(br, 'rb')
            except OSError:
                return super().send_head()
            self.send_response(200)
            self.send_header('Content-Type', self.guess_type(path))
            self.send_header('Content-Length', str(os.fstat(f.fileno()).st_size))
            self.send_header('Content-Encoding', 'br')
            self.end_headers()
            return f
        return super().send_head()

    def end_headers(self):
        if self.path.split('?', 1)[0] != '/gpu-back.html':  # finding 1773, as in deploy/Caddyfile
            self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cross-Origin-Resource-Policy', 'cross-origin')
        self.send_header('Cache-Control', 'no-store, no-cache, must-revalidate')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        # OT3-322 (M4): same policy as deploy/Caddyfile, plus any loopback port: the harness and a
        # local dev world serve the page from one port and the world (ws + /auth, /locker) on another.
        self.send_header('Content-Security-Policy', "connect-src 'self' ws://127.0.0.1:* ws://localhost:* "
                         "http://127.0.0.1:* http://localhost:* blob: data:")
        super().end_headers()

socketserver.TCPServer.allow_reuse_address = True
url = f"http://{HOST}:{PORT}/"
# Bind BEFORE announcing, so a failure never prints "serving …" and then dies. Constructing the
# server binds AND listens, so the browser can connect immediately afterwards — no sleep or
# background thread needed. OPENMW_OPEN=0 to stay put (headless/QA runs).
try:
    srv = socketserver.ThreadingTCPServer((HOST, PORT), H)
except OSError as e:
    # Non-technical users double-click this; a raw traceback tells them nothing. The common
    # case by far is a second copy already running, or the port taken by something else.
    print(f"\nCould not start on port {PORT}: {e.strerror or e}\n")
    print("Most likely OpenTES3 is already running — check your browser or")
    print(f"other terminal windows, or just open  http://{HOST}:{PORT}/")
    print(f"\nOtherwise, use a different port:   PORT=8911 python3 server.py")
    raise SystemExit(1)
print(f"OpenTES3: serving {url}  "
      f"(local only; set OPENMW_HOST=0.0.0.0 to expose on your network)")
print(f"          multiplayer paths (/w/ /auth/ /locker/ /worlds /ws) -> {MP_UPSTREAM}  "
      f"(set OPENMW_MP_UPSTREAM to change)")
if S3_ENABLED:
    print(f"          mwdata/ served from S3: {S3_ENDPOINT}/{S3_BUCKET}"
          f"{'/' + S3_PREFIX if S3_PREFIX else ''}  (local disk mwdata/ ignored)")
if os.environ.get('OPENMW_OPEN', '1').strip().lower() not in ('0', 'false', 'no', ''):
    print("opening your browser… (needs desktop Chrome/Chromium; OPENMW_OPEN=0 to skip)")
    webbrowser.open(url)
srv.serve_forever()
