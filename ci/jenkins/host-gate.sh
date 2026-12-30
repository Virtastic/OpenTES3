#!/usr/bin/env bash
# Post-deploy gate for the PUBLIC hostnames (OT3-111). deploy/deploy-compose.sh runs it after
# the swap and rolls the images back on a failure (ci/jenkins/deploy-test.sh did, OT3-121).
#
# Usage: host-gate.sh <public-host> [<apex-host>]
#        e.g. host-gate.sh <PUBLIC_HOST> <APEX_HOST>
#
# OT3-278: v2 sits behind a CDN (proxied DNS) with an origin certificate on the edge Caddy
# (deploy/edge/README.md, deploy/edge/opentes3.caddy). These checks go through the CDN, so they
# prove what a player gets, including the CDN's own certificate and that the CDN passes the
# isolation headers and Cache-Control through untouched. They cannot see the origin directly
# (the firewall admits only the CDN). Nothing is purged here: the engine is content-hashed
# (/e/<hash>/) and the pages are no-cache, so a deploy needs no CDN purge.
#   - <public-host> serves the game over valid https with the isolation headers intact, the
#     front page (the chooser, OT3-293), the sign-in page at /play, and the gateway on the same
#     origin;
#   - single player (sp-gate.sh): the chooser's two cards, the engine files with the right
#     types, isolation headers and brotli, ?nomw without a redirect, no retail data for an
#     anonymous visitor. SP_GATE=0 skips it;
#   - <apex-host> 301s to https://<public-host>, keeping path and query, on http and https.
#
# OT3-3655: a gate that saw nothing must not say ok. EXPECT_ENGINE (12 hex, the build just deployed) is compared with the one the
# page names, for up to EXPECT_WAIT seconds (default 30). Asked past the CDN's copies (a query of its own) another build is a FAIL;
# only at the plain address it is the CDN's old copy: a WARN, for a purge mends that and going back does not. EXPECT_PAGE (sha256
# of the image's index.html) finds a page of another build of the same engine; it only warns, a CDN may write into a page.
# curl verifies certificates by default, so an expired or missing cert fails here too.
set -uo pipefail

HOST="${1:?usage: host-gate.sh <public-host> [<apex-host>]}"
APEX="${2-}"
FAILED=0
pass() { echo "  ok   $1"; }
fail() { echo "  FAIL $1 -> $2"; FAILED=$((FAILED+1)); }
CURL="${CURL:-curl}"

echo "==> host gate: https://$HOST${APEX:+ (apex $APEX)}"

c=$($CURL -s -o /dev/null -w '%{http_code}' --max-time 20 "https://$HOST/")
[ "$c" = 200 ] && pass "https://$HOST/ 200 (TLS valid)" || fail "https://$HOST/" "got $c (000 = TLS/DNS/connect failure)"

H=$($CURL -s -D- -o /dev/null --max-time 20 "https://$HOST/index.html")
grep -qi 'cross-origin-opener-policy: *same-origin' <<<"$H" && pass "COOP same-origin through the edge" || fail "COOP" "the edge dropped it; the engine cannot start"
grep -qi 'cross-origin-embedder-policy: *require-corp' <<<"$H" && pass "COEP require-corp through the edge" || fail "COEP" "the edge dropped it; the engine cannot start"

# Everything else here is just as true of the build from before: is it this one?
if [ -n "${EXPECT_ENGINE:-}" ]; then
  end=$((SECONDS + ${EXPECT_WAIT:-30}))
  names() { $CURL -s --max-time 20 "https://$HOST/index.html$1" | python3 -I "$(dirname "$0")/../../deploy/mp-health.py" --page-engine 2>/dev/null; }   # OT3-3671
  while :; do
    V=$(names "?gate=$$$SECONDS") E=$(names "")
    [ "$V$E" != "$EXPECT_ENGINE$EXPECT_ENGINE" ] && [ "$SECONDS" -lt "$end" ] || break
    sleep 5
  done
  if [ "$V" != "$EXPECT_ENGINE" ]; then fail "the public page" "it names engine '${V:-none}', not $EXPECT_ENGINE: this is not the build just deployed"
  elif [ "$E" != "$EXPECT_ENGINE" ]; then echo "  WARN PLAYERS STILL GET THE OLD PAGE (engine '${E:-none}') from the CDN: purge https://$HOST/index.html there NOW; the site itself serves $EXPECT_ENGINE"
  else pass "players get the page of build $EXPECT_ENGINE"; fi
  if [ -n "${EXPECT_PAGE:-}" ]; then
    G=$($CURL -s --max-time 20 "https://$HOST/index.html?gate=$$$SECONDS" | sha256sum | cut -d' ' -f1)
    [ "$G" = "$EXPECT_PAGE" ] && pass "index.html is the image's, byte for byte" || echo "  WARN index.html is not byte for byte the image's (same engine): an older page of this engine, or the CDN wrote into it"
  fi
else echo "  WARN the build the public page names was NOT compared (no EXPECT_ENGINE): every line here can be true of the version from before"; fi

# The sign-in page moved to /play when "/" became the chooser (OT3-293); it is the gateway's.
S=$($CURL -s --max-time 20 "https://$HOST/play")
grep -q 'id="options"' <<<"$S" && pass "/play is the sign-in page (gateway, same origin)" || fail "/play" "not the sign-in page: ${S:0:120}"

P=$($CURL -s --max-time 20 "https://$HOST/auth/providers")
if ! grep -q '"providers"' <<<"$P"; then fail "/auth/providers" "got: ${P:0:120}"
elif tr -d ' ' <<<"$P" | grep -q '"providers":\[\]'; then fail "/auth/providers" "the list is empty: nobody can sign in"
else pass "/auth/providers reaches the gateway, and offers a sign-in"; fi

# Sign-in must come back to THIS host over https (X-Forwarded-Proto survives every hop).
R=$($CURL -s -o /dev/null -w '%{redirect_url}' --max-time 20 "https://$HOST/auth/nosuchprovider/start")
case "$R" in
  "https://$HOST/"*) pass "sign-in returns to https://$HOST ($R)" ;;
  "") fail "sign-in return URL" "no answer, or one that sends the player nowhere" ;;
  *) fail "sign-in return URL" "points at $R, not https://$HOST" ;;
esac

if [ -n "$APEX" ]; then
  for scheme in https http; do
    out=$($CURL -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 20 "$scheme://$APEX/some/path?q=1")
    want="https://$HOST/some/path?q=1"
    if [ "$scheme" = https ]; then
      [ "$out" = "301 $want" ] && pass "$scheme://$APEX 301 -> $want" || fail "$scheme://$APEX redirect" "got '$out', want '301 $want'"
    else
      # http may hop via https://$APEX first (Caddy's automatic HTTPS redirect); follow it.
      fin=$($CURL -s -o /dev/null -L --max-redirs 3 -w '%{url_effective}' --max-time 20 "$scheme://$APEX/some/path?q=1")
      [ "$fin" = "$want" ] && pass "$scheme://$APEX ends at $want" || fail "$scheme://$APEX redirect" "ended at '$fin' ($out)"
    fi
  done
else echo "  --   no apex host given: its redirect was not looked at"; fi

# OT3-293: single player, through the edge. Same script deploy-test.sh runs on the test host.
if [ "${SP_GATE:-1}" != 0 ]; then
  CURL="$CURL" bash "$(dirname "$0")/sp-gate.sh" "https://$HOST" || FAILED=$((FAILED+1))
else echo "  WARN single player was NOT looked at (SP_GATE=0)"; fi

[ "$FAILED" -eq 0 ] && { echo "==> host gate passed"; exit 0; }
echo "==> host gate: $FAILED check(s) failed"; exit 1
