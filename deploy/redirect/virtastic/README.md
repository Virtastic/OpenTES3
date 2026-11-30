# morrowind.virtastic.app: the "openmw-web is now OpenTES3" page (OT3-1019)

> **CONFIRM WITH THE MAINTAINER FIRST: this changes v1's hosting.** Deploying it replaces what
> morrowind.virtastic.app (v1, openmw-web) serves on the shared host. Get an explicit "yes,
> deploy" for this change, as for any deploy (AGENTS.md). The v1 code and branches are not
> touched; only the edge Caddy's vhost for that hostname changes.

## What is here

| file | what |
|---|---|
| `index.html` | The page. One file, no network requests: CSS, icon and both fonts are inline. It says that openmw-web is now OpenTES3, counts down 8 seconds and replaces the location with play.opentes3.com. "Go now" goes at once, "Stay on this page" stops the countdown, a link leads to opentes3.com. Without scripts, a `<noscript>` meta refresh goes to the front door after the same 8 seconds and the links still work. |
| `fonts/*FontLicense.txt` | The SIL OFL 1.1 texts of the two embedded fonts (OpenMW's Mystic Cards and Demonic Letters, unmodified). Served at `/fonts/`. |
| `Caddyfile.snippet` | The `(virtastic_redirect)` snippet for the edge Caddy: the page for every path with a 200, 410 for v1's machine endpoints, `/robots.txt`, headers. |
| `screens/` | Screenshots at 1280x800 and 390x844 (headless Chrome). |

Test: `server/test/redirect-virtastic.test.ts` (path mapping, countdown, Stay, reduced motion,
noscript, canonical, noindex, no external requests, the snippet's routing).

### Where an old address goes

`openTes3Target(pathname, search)` in `index.html` (its own `<script id="target-map">` block):

| old address on morrowind.virtastic.app | goes to |
|---|---|
| `/play`, `/join`, `/auth/*`, `/?play=online`, any game URL with `mp`, `mpticket`, `mphome`, `mpserver` or `mpaccount` | `https://play.opentes3.com/play` (the Morrowind Online sign-in) |
| `?nomw` (the free demo), `?src=local`, `?src=hosted`, `/?play=sp` | `https://play.opentes3.com/?play=sp` (the chooser's Morrowind step, where the demo, your own Data Files and the hosted copy are the choices); `&safe=1` is kept |
| `/mods.html` | `https://play.opentes3.com/mods.html` |
| anything else | `https://play.opentes3.com/` (the chooser) |

Nothing else from the old address is carried: no v1 ticket, account, server value or fragment
(v1 kept its session tickets in the fragment). `/index.html?nomw` itself is not the target
because the ticket asks for the chooser; the demo is one click from its Morrowind step.

### Why a 200 page and not a 301

A permanent redirect at the edge is the SEO-correct move, but the visitor would land on
play.opentes3.com with no word of why the address changed. The maintainer wants them to read it,
so every page path answers 200 with this page and the page redirects. Search engines are told by
`<meta name="robots" content="noindex">`, the `X-Robots-Tag: noindex` header and
`<link rel="canonical" href="https://play.opentes3.com/">`; `/robots.txt` allows crawling so
that they can read those. The page is served in place at every path (no 302 to `/?from=...`):
the address bar keeps the old path, which the page reads itself, and there is one round trip
less.

v1's machine endpoints (`/w/*`, `/ws`, `/worlds*`, `/clientlog`, `/locker/*`, `/saves*`,
`/mwdata*`, the engine files) answer **410** with a one-line text pointing at play.opentes3.com:
a v1 tab still open calls them, and an HTML page is no answer to a WebSocket or a JSON call.
Deploying this ends v1 online play on that hostname; v1's containers (`morrowind`, `openmw-mp`)
keep running until the maintainer decides otherwise (not part of this change).

## Local dry run (laptop, no VPS)

Runs the snippet in a throwaway Caddy with the page mounted, exactly as the edge will serve it,
and probes it. Keep it to one CPU (`--cpus=1`) while a gate runs.

```
cd deploy/redirect/virtastic
W=$(mktemp -d)
cat > "$W/Caddyfile" <<'EOF'
{
	auto_https off
	admin off
}
import /etc/caddy/virtastic-redirect.caddy
http://:8080 {
	import virtastic_redirect
}
EOF
docker run --rm --cpus=1 -m 256m -v "$W/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v "$PWD/Caddyfile.snippet:/etc/caddy/virtastic-redirect.caddy:ro" \
  caddy:2 caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile     # "Valid configuration"
docker run -d --name ot3-redirect-try --cpus=1 -m 256m -p 127.0.0.1:18419:8080 \
  -v "$W/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$PWD/Caddyfile.snippet:/etc/caddy/virtastic-redirect.caddy:ro" \
  -v "$PWD:/data/virtastic-redirect:ro" caddy:2
for p in / '/?nomw' /play /old/deep/path /w/vvardenfell /worlds /robots.txt /fonts/MysticCardsFontLicense.txt; do
  printf '%-36s ' "$p"; curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:18419$p"
done      # 200 200 200 200 410 410 200 200
docker rm -f ot3-redirect-try
```

Open `http://127.0.0.1:18419/?nomw` in a browser before removing it: the countdown names
`play.opentes3.com/?play=sp`.

## Deploying on the shared host (only with the maintainer's go-ahead)

Layout (AGENTS.md "Production layout"): CDN (proxied DNS) → the edge Caddy container
(`/opt/edge`, one vhost file per site in `/opt/edge/sites/`, reloaded in place) → the site's
container. For morrowind.virtastic.app the site's container is v1's `morrowind`; after this
change the edge answers that hostname itself and proxies nothing to v1.

The box is shared: never restart the edge container (a **reload** keeps every other site and
every game socket up), never touch another site's file, never prune.

**0. Find the pieces** (read-only):

```
ssh ovh-vps
EDGE=$(docker ps --format '{{.Names}} {{.Image}}' | awk '/caddy/ {print $1}')   # the edge container; check it is the one
echo "$EDGE"
docker inspect "$EDGE" --format '{{range .Mounts}}{{.Source}} -> {{.Destination}}{{println}}{{end}}'
grep -n 'import' /opt/edge/Caddyfile                       # how the site files are imported (e.g. sites/*.caddy)
OLD=$(grep -l 'morrowind\.virtastic\.app' /opt/edge/sites/*.caddy); echo "$OLD"   # exactly one file
cat "$OLD"
```

Stop and ask if `OLD` is not exactly one file, if its site block names other hostnames as well,
or if `/data` is not among the edge container's mounts (the page needs a directory the container
already sees; adding a mount means recreating the edge container, which is a bigger change).

**1. Copy the page into the edge's data volume** (`/data` inside the container; its host path
is the `-> /data` line above, written `$DATA` below):

```
# from the laptop
rsync -av --dry-run deploy/redirect/virtastic/index.html deploy/redirect/virtastic/fonts ovh-vps:/tmp/virtastic-redirect/
rsync -av           deploy/redirect/virtastic/index.html deploy/redirect/virtastic/fonts ovh-vps:/tmp/virtastic-redirect/
# on the host
sudo install -d -m 755 "$DATA/virtastic-redirect"
sudo cp -r /tmp/virtastic-redirect/. "$DATA/virtastic-redirect/"
docker exec "$EDGE" ls -la /data/virtastic-redirect /data/virtastic-redirect/fonts   # the container sees them
```

This changes nothing that is served yet.

**2. Back up the old vhost, outside the imported directory** (a `.bak` inside `sites/` could be
picked up by a broad import glob):

```
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
sudo install -d -m 700 /opt/edge/backup
sudo cp -a "$OLD" "/opt/edge/backup/$(basename "$OLD").$STAMP"
ls -la /opt/edge/backup/
```

**3. Write the new vhost.** Same file name (`$OLD`), so the import order does not change. Its
content: `Caddyfile.snippet` (copy it to the host as `/tmp/virtastic-redirect/Caddyfile.snippet`),
then the old site block with its body replaced, keeping the old block's own `tls` line and
`log` block exactly as they were:

```
morrowind.virtastic.app {
	tls ...                                   # unchanged, from the old file
	import virtastic_redirect
	log { ... }                               # unchanged, from the old file, if it had one
}
```

Assemble it in `/tmp` first and read it: `cat /tmp/virtastic-redirect/new.caddy`. If the old
file held anything besides this site block (a shared snippet, a second site), stop and ask.

**4. Dry run on the host: validate before anything is served.** Validate the whole edge config
with the new file in place, without reloading:

```
sudo cp /tmp/virtastic-redirect/new.caddy "$OLD"
docker exec "$EDGE" caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
```

`Valid configuration` → step 5. Anything else → put the old file back
(`sudo cp -a "/opt/edge/backup/$(basename "$OLD").$STAMP" "$OLD"`); nothing was served from the
broken file, because nothing was reloaded. (Use the edge's own config path if it is not
`/etc/caddy/Caddyfile`: `docker inspect "$EDGE" --format '{{.Config.Cmd}}'`. If that command
line has `--watch`, writing the file IS a reload: then validate the new file first with a
throwaway `caddy:2` container as in the local dry run, with the tls line swapped for
`tls internal`, and only then copy it over `$OLD`.)

**5. Reload (not restart):**

```
docker exec "$EDGE" caddy reload --adapter caddyfile --config /etc/caddy/Caddyfile
```

**6. Purge the CDN** for the hostname (the virtastic.app zone, not opentes3.com's): purge
`https://morrowind.virtastic.app/` and the other cached URLs, or everything for the hostname.
The page is `no-cache`, but anything the CDN cached from v1 must go.

**7. Confirm by what changed** (from the laptop, `--http1.1`, capture before grepping):

```
H=https://morrowind.virtastic.app
body=$(curl -s --http1.1 "$H/?nomw"); grep -c 'openmw-web is now OpenTES3' <<<"$body"    # 1
curl -s --http1.1 -o /dev/null -w '%{http_code}\n' "$H/"                # 200
curl -s --http1.1 -o /dev/null -w '%{http_code}\n' "$H/old/deep/path"  # 200
curl -s --http1.1 -o /dev/null -w '%{http_code}\n' "$H/worlds"         # 410
curl -sI --http1.1 "$H/" | grep -i 'x-robots-tag\|cache-control'      # noindex, no-cache
curl -s --http1.1 -o /dev/null -w '%{http_code}\n' https://play.opentes3.com/   # 200: the other sites are untouched
```

Then open `https://morrowind.virtastic.app/?nomw` in a browser: the page, the countdown naming
`play.opentes3.com/?play=sp`, and after 8 seconds the chooser's Morrowind step.

**Rollback** (any time, a few seconds):

```
sudo cp -a "/opt/edge/backup/$(basename "$OLD").$STAMP" "$OLD"
docker exec "$EDGE" caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
docker exec "$EDGE" caddy reload  --adapter caddyfile --config /etc/caddy/Caddyfile
```

and purge the CDN again. v1's containers were never touched, so the old site is back as it was.
The page files in `$DATA/virtastic-redirect` can stay; they are served by nothing once the old
vhost is back.

**Afterwards:** record the deploy (date, the backup file name) on OT3-1019 in Plane.

## Changing the page

Edit `index.html` (the fonts are base64 in the `<style id="fonts">` block; leave it alone), run
`ci/capped.sh 2 -- npx tsx --test test/redirect-virtastic.test.ts` from `server/`, retake the
screenshots (headless Chrome from `openmw-harness-peer:local`, `--window-size=1280,800` and
`390,844`, against the local dry run above), and deploy with steps 1, 4, 5 and 6 (the vhost
does not change).
