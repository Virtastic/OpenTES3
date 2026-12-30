# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#
# OT3-694: purge the CDN copy of the stable-named page files after a deploy's swap.
# Sourced by deploy/deploy-compose.sh (step 7b), not run. The caller sets ENGINE_IMAGE,
# PUBLIC_HOST, DRY (1 = print, do nothing) and CDN_PURGE (0 = --no-cdn-purge), and defines say().
#
# The page files keep their names across releases (index.html, launcher.html, the root .js, /ui/*).
# The origin sends no-cache for them, but a CDN edge can still hold a copy from before the swap
# (2026-11-16: an edge served a cached 404-immutable from the old build and failed the gates), so
# purge exactly those URLs once the new containers are healthy and before the gates read them.
# Content-hashed engine files (the e/<hash> tree) and the game data are left cached; the whole
# zone is never purged.
#
# THE TOKEN NEVER LIVES IN THE REPO. A Cloudflare API token with Zone > Cache Purge on the zone,
# from the environment: CF_API_TOKEN or CLOUDFLARE_API_TOKEN, else the file named by
# CF_API_TOKEN_FILE (default ~/.config/opentes3/cf-purge-token). The zone: CF_ZONE_ID or
# CLOUDFLARE_ZONE_ID; without one it is looked up by the public host's registrable name (the
# token then also needs Zone > Read). No token: the step warns, prints the URLs to purge by hand
# and the deploy goes on. A dry run with a token prints the API requests it would send (the token
# shown as <token>) and sends nothing.
#
# FAILS SOFT: every failure (no python3, the API unreachable, a refused purge, a token without
# the zone) prints one WARN line and returns 0; the deploy never stops or rolls back over it
# (deploy-compose.sh also calls it in an `||` list). The error text never carries the token.

cdn_purge_urls() {
  local f
  for f in "" $(docker run --rm --entrypoint sh "$ENGINE_IMAGE" -c \
      'cd /srv && { find . -maxdepth 1 -type f; find ./ui -type f; } | sed "s#^\./##" | grep -v "\.br$"' 2>/dev/null); do
    echo "https://$PUBLIC_HOST/$f"
  done
  echo "https://$PUBLIC_HOST/play"; echo "https://$PUBLIC_HOST/play.js"
  # The stable page paths Caddy rewrites to a file above (deploy/Caddyfile @door, @importsave).
  echo "https://$PUBLIC_HOST/join"; echo "https://$PUBLIC_HOST/import-save"
}

cdn_purge() {
  [ "${CDN_PURGE:-1}" = 1 ] || { say "7b/8 CDN purge: skipped (--no-cdn-purge)"; return 0; }
  [ -n "${PUBLIC_HOST:-}" ] || { say "7b/8 CDN purge: no --public-host, nothing to purge"; return 0; }
  local tok="${CF_API_TOKEN:-${CLOUDFLARE_API_TOKEN:-}}" tf="${CF_API_TOKEN_FILE:-$HOME/.config/opentes3/cf-purge-token}" urls
  [ -z "$tok" ] && [ -r "$tf" ] && tok="$(tr -d ' \n' < "$tf")"
  urls="$(cdn_purge_urls)"
  say "7b/8 CDN purge of $(printf '%s\n' "$urls" | wc -l) stable-named page URLs on $PUBLIC_HOST"
  # OT3-3656: an image that did not answer leaves four addresses, and the purge of those would look like a good one.
  case "$urls" in */index.html*) ;; *) echo "    WARN: the engine image did not name its page files: index.html is NOT in this list. Purge it by hand." >&2 ;; esac
  if [ -z "$tok" ]; then
    echo "    WARN: no CDN purge token (CF_API_TOKEN / CLOUDFLARE_API_TOKEN, or $tf): nothing purged." >&2
    echo "    The operator must purge these by hand if the CDN caches them:" >&2
    printf '      %s\n' $urls >&2
    return 0
  fi
  CF_TOKEN="$tok" CF_ZONE_ID="${CF_ZONE_ID:-${CLOUDFLARE_ZONE_ID:-}}" PURGE_DRY="${DRY:-0}" \
    PURGE_HOST="$PUBLIC_HOST" PURGE_URLS="$urls" python3 -I - <<'PYEOF' \
    || echo "    WARN: CDN purge failed (above); the gates may read a stale edge copy" >&2
import json, os, sys, urllib.request
tok, host, dry = os.environ["CF_TOKEN"], os.environ["PURGE_HOST"], os.environ["PURGE_DRY"] == "1"
urls = [u for u in os.environ["PURGE_URLS"].split() if u]
API = "https://api.cloudflare.com/client/v4"
def show(method, path, body=None):
    print("    + %s %s%s  (Authorization: Bearer <token>)%s" % (method, API, path,
          "" if body is None else "  " + json.dumps(body)))
def api(method, path, body=None):
    req = urllib.request.Request(API + path, method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": "Bearer " + tok, "Content-Type": "application/json",
                 "User-Agent": "opentes3-deploy/1"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=20))
    except Exception as e:  # HTTPError, URLError, timeout, bad JSON: one line, no traceback
        sys.exit("%s %s: %s" % (method, path.split("?")[0], e))
zone = os.environ.get("CF_ZONE_ID") or ""
if not zone:
    name = ".".join(host.split(".")[-2:])
    if dry:
        show("GET", "/zones?name=" + name)
        zone = "<zone id of %s>" % name
    else:
        r = api("GET", "/zones?name=" + name)
        if not r.get("result"): sys.exit("zone %s not visible to the token" % name)
        zone = r["result"][0]["id"]
for i in range(0, len(urls), 30):
    body = {"files": urls[i:i+30]}
    if dry:
        show("POST", "/zones/%s/purge_cache" % zone, body)
        continue
    r = api("POST", "/zones/%s/purge_cache" % zone, body)
    if not r.get("success"): sys.exit("purge refused: %s" % r.get("errors"))
print("    %s %d URLs" % ("dry run: would purge" if dry else "purged", len(urls)))
PYEOF
}
