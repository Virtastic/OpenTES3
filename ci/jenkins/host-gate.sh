#!/usr/bin/env bash
# Post-deploy gate for the PUBLIC hostnames (OT3-111). deploy-test.sh runs it after the swap;
# a failure there rolls the deploy back (OT3-121).
#
# Usage: host-gate.sh <public-host> [<apex-host>]
#        e.g. host-gate.sh play.opentes3.com opentes3.com
#
# v2 has no CDN: the shared edge Caddy terminates TLS with its own automatic certificates
# (deploy/edge/opentes3.caddy), so there is no cache to purge, only the two hosts to prove:
#   - <public-host> serves the game over valid https with the isolation headers intact, the
#     front page (the chooser, OT3-293), the sign-in page at /play, and the gateway on the same
#     origin;
#   - single player (sp-gate.sh): the chooser's two cards, the engine files with the right
#     types, isolation headers and brotli, ?nomw without a redirect, no retail data for an
#     anonymous visitor. SP_GATE=0 skips it;
#   - <apex-host> 301s to https://<public-host>, keeping path and query, on http and https.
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

# The sign-in page moved to /play when "/" became the chooser (OT3-293); it is the gateway's.
S=$($CURL -s --max-time 20 "https://$HOST/play")
grep -q 'id="options"' <<<"$S" && pass "/play is the sign-in page (gateway, same origin)" || fail "/play" "not the sign-in page: ${S:0:120}"

P=$($CURL -s --max-time 20 "https://$HOST/auth/providers")
grep -q '"providers"' <<<"$P" && pass "/auth/providers reaches the gateway" || fail "/auth/providers" "got: ${P:0:120}"

# Sign-in must come back to THIS host over https (X-Forwarded-Proto survives both hops).
R=$($CURL -s -o /dev/null -w '%{redirect_url}' --max-time 20 "https://$HOST/auth/nosuchprovider/start")
case "$R" in
  "https://$HOST/"*|"") pass "sign-in returns to https://$HOST${R:+ ($R)}" ;;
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
fi

# OT3-293: single player, through the edge. Same script deploy-test.sh runs on the test host.
if [ "${SP_GATE:-1}" != 0 ]; then
  CURL="$CURL" bash "$(dirname "$0")/sp-gate.sh" "https://$HOST" || FAILED=$((FAILED+1))
fi

[ "$FAILED" -eq 0 ] && { echo "==> host gate passed"; exit 0; }
echo "==> host gate: $FAILED check(s) failed"; exit 1
