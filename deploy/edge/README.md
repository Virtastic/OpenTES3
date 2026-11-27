# Edge config for the v2 game host (OT3-93, OT3-278)

Placeholders used below: `<PUBLIC_HOST>` (the game hostname), `<APEX_HOST>` (the bare domain
that redirects to it), `<HOST>` (the ssh alias of the server), `<DOCKER_NET_CIDR>` (the subnet of
the docker network the containers share, `docker network inspect <net>`). Nothing in the repo
holds the real values.

## Layout

```
browser --https--> CDN (proxied DNS) --https, origin cert--> edge Caddy :443
        --http--> engine container Caddy :8080 (deploy/Caddyfile; static site + game)
        --http--> gateway+peer container :8080 (server/Dockerfile.simpeer tier2; MP_UPSTREAM)
```

- The host firewall lets only the CDN's published ranges reach :443. Nothing else is published.
- The edge Caddy (`opentes3.caddy`) terminates the CDN's TLS with the CDN's **origin
  certificate** (`ORIGIN_CERT` / `ORIGIN_KEY`, mounted read-only). No ACME: the CDN serves the
  public certificate. Set the CDN's TLS mode to "full (strict)" so the CDN verifies the origin
  certificate.
- The engine container serves `/`, `/join`, the game page and the engine files itself and
  proxies only the gateway paths (`/play`, `/auth/*`, `/worlds`, `/w/*`, `/ws`, `/locker/*`,
  `/mwdata/*`, `/mwdata-manifest.json`, `/mwdata-mods.json`, `/clientlog`, `/admin`). Single
  player keeps working during a gateway restart. Never route `/` to the gateway at the edge.
- The hosted game data (`/mwdata*`) is answered only to a signed-in account whose `.esm` files
  passed the ownership check (docs/LEGAL.md).
- The CDN must not cache or transform anything the engine Caddy marks `no-cache`, and must not
  compress (Range on the streamed assets, precompressed `.br`). WebSockets must be enabled.

## Client address through the chain (read this before a playtest)

Every per-address control keys on the gateway's `clientIp()` (server/src/net/http.ts):
`[limits] loginPerMinPerIp`, `maxConnsPerIp`, IP bans, the admin and create/revive rate
limits, the audit logs, and (through the gateway's `X-Omw-Client-IP` stamp on the WebSocket
splice) the world's own per-IP cap and bans. If the chain is misconfigured, **every player
collapses to one address** and those limits become server-wide: the sixth sign-in in a minute
is refused for everyone.

Caddy keeps an incoming `X-Forwarded-For` only from a peer listed in `trusted_proxies`; from any
other peer it **replaces** the header with that peer's address. With no settings, the gateway
sees `X-Forwarded-For: <edge container>` for every player. The settings needed at each layer:

| layer | setting | why |
|---|---|---|
| edge Caddy (`opentes3.caddy`) | `servers { trusted_proxies static <CDN ranges>; client_ip_headers CF-Connecting-IP }` (env `CDN_RANGES`), and `header_up X-Forwarded-For {client_ip}` | the edge believes the CDN's client header only from the CDN's addresses and hands on exactly one address |
| engine Caddy (`deploy/Caddyfile`) | `servers { trusted_proxies static private_ranges }` (default; env `MP_TRUSTED_PROXIES` narrows it, e.g. to `<DOCKER_NET_CIDR>`) | it appends the edge container to the edge's header instead of replacing it |
| gateway (`config.toml`) | `[limits] trustedProxies = ["<DOCKER_NET_CIDR>"]` | the gateway walks `X-Forwarded-For` right to left through the edge container to the client |

What each hop then sees, for both plain HTTP and the WebSocket upgrade (same proxy, same
headers):

1. edge Caddy: socket peer = a CDN node (in `CDN_RANGES`), `{client_ip}` = `CF-Connecting-IP`.
   A request from outside `CDN_RANGES` (firewall bypass) gets `{client_ip}` = its own address.
2. engine Caddy: peer = edge container (private), so `X-Forwarded-For: <client>, <edge container>`.
3. gateway: peer = engine container (private, trusted as today); the walk drops
   `<edge container>` (in `trustedProxies`) and stops at `<client>`.
4. world: peer = the gateway over loopback, `X-Omw-Client-IP: <client>`.

No header can make a client look like loopback: `clientIp()` refuses a loopback value from any
forwarded header, so loopback (system peer and harness trust) still needs a real loopback
socket.

**Alternative (no `{client_ip}` at the edge):** keep the full chain and let the gateway read
the CDN header itself: edge without the `header_up X-Forwarded-For` line, engine container env
`MP_STRIP_CDN_HEADER=X-Omw-Unused` (so it stops stripping `CF-Connecting-IP`), and
`[limits] cdnClientIpHeader = "cf-connecting-ip"`, `cdnRanges = [<CDN ranges>]`. The gateway
honours the header only when the walk ends on an address in `cdnRanges`.

**Checking it on the host** (after the deploy, two different clients): the gateway log's
`auth.*` / `conn.*` lines must show the two clients' own addresses, never the edge container.

The CDN's ranges change occasionally; refresh `CDN_RANGES` (and `cdnRanges` if used) from the
CDN's published list when it does.

## CDN cache settings (OT3-693, OT3-694)

- **Browser Cache TTL: "Respect Existing Headers"** (zone setting `browser_cache_ttl = 0`, set
  2026-11-17). Any other value overrides the origin's `no-cache` on the stable-named page files
  (index.html, launcher.html, spsaves.js, spmods.js, waitoverlay.js, /ui/*, /play.js), so a
  returning browser keeps an old page for that long after a deploy and runs it against a new
  engine. The origin already sends the right header per file: `no-cache` for those, a year and
  `immutable` for the content-hashed `/e/<hash>/*` (deploy/Caddyfile; test caddy-immutable).
  Check: `curl -sI --http1.1 https://play.opentes3.com/spsaves.js` shows `Cache-Control: no-cache`.
- **Purge after each deploy:** `deploy/deploy-compose.sh` step 7b purges those page URLs at the
  edge once the new containers are healthy (`deploy/lib/cdn-purge.sh`). It reads a Cloudflare
  API token with Zone > Cache Purge from `CF_API_TOKEN` or `CLOUDFLARE_API_TOKEN` in the
  environment, or `~/.config/opentes3/cf-purge-token` (never the repo), and the zone id from
  `CF_ZONE_ID` or `CLOUDFLARE_ZONE_ID` (without one it looks the zone up by name, which also needs
  Zone > Read). Without a token it warns and prints the URLs to purge by hand; `--dry-run` prints
  the API requests it would send, with the token hidden. It fails soft: a purge that fails (API
  unreachable, refused, no python3) prints a WARN and the gates run next; it never rolls back a
  deploy whose containers are healthy.

## Maintainer steps

1. **DNS** at the CDN: `<PUBLIC_HOST>` and `<APEX_HOST>` (and `www`, optional) proxied through
   the CDN to the host's address. Lower the TTL first when changing.
2. **Origin certificate**: create one at the CDN for `<PUBLIC_HOST>` and `<APEX_HOST>`, store
   the cert and key on the host outside the repo, mount them read-only into the edge container
   at `ORIGIN_CERT` / `ORIGIN_KEY`.
3. **Firewall**: only the CDN's ranges may reach :443; nothing else is published.
4. **Edge site**: `opentes3.caddy` with `PUBLIC_HOST`, `APEX_HOST`, `OPENTES3_UPSTREAM`,
   `CDN_RANGES`, `ORIGIN_CERT`, `ORIGIN_KEY` set in the edge container's environment. Its global
   `servers` block applies to every site in that Caddy; if the edge serves other sites, merge it
   with theirs. Then `caddy validate` and `caddy reload` (reload, not restart).
5. **Containers on one network**: the engine container's name matches `OPENTES3_UPSTREAM`
   (default `opentes3:8080`), its `MP_UPSTREAM` names the gateway container.
6. **Gateway config** (`config.toml`): `[limits] trustedProxies` as above; `[locker] hosts`
   includes `<PUBLIC_HOST>`; `[auth] returnUrl` empty (derived from the request origin) or
   `https://<PUBLIC_HOST>/`, never the apex.
7. **OAuth redirect URIs**: `https://<PUBLIC_HOST>/auth/google/callback` and
   `https://<PUBLIC_HOST>/auth/discord/callback` at the providers and in
   `[auth.google].redirectUri` / `[auth.discord].redirectUri` (several may be listed, OT3-96).
8. **Config check**: start from `deploy/config.playtest.example.toml` and pass
   `--config-path <DATA_DIR>/config.toml --config-profile playtest` to `deploy/deploy-compose.sh`:
   its pre-flight checks the host's file (read-only) and refuses on an ERROR.
   **Deploy gate**: `deploy/deploy-compose.sh` runs `ci/jenkins/host-gate.sh <PUBLIC_HOST> <APEX_HOST>`
   (including `sp-gate.sh`; `SP_GATE=0` skips it) and `deploy/mp-health.py --probe`.
9. **No year-long caches on root-level scripts.** Only `/e/<hash>/` and the data archives may
   be `immutable`; the edge and the CDN must not add caching of their own. `sp-gate.sh` fails a
   deploy that does.
10. **Single player while the gateway is down**: after the first deploy, `docker stop` the
    gateway once and check `https://<PUBLIC_HOST>/` still shows both cards and
    `/index.html?nomw` boots, then start it again.
