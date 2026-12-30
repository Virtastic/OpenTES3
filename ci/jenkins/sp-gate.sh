#!/usr/bin/env bash
# Single-player gate (OT3-293): every deployment also serves single player, so a deploy is not
# good until a visitor can still pick "Morrowind" on the front page and the engine it boots is
# served the way the engine needs. HTTP-level only, run from a checkout by host-gate.sh against
# the public origin: curl, bash, and python3 for deploy/mp-health.py, which reads the page's engine
# for every gate (OT3-3671). Piped alone over ssh, as the retired deploy-test.sh does, it does not
# find that file and FAILS at "engine version".
#
# Usage: sp-gate.sh <base-url>
#   SP_EXPECT=auto|on|off   single player offered? auto (default) reads GET /worlds
#                           `singlePlayer`; an unreachable gateway counts as on, exactly as the
#                           chooser does (launcher.html singlePlayerOn).
#   SP_GATEWAY=any|down     down: also assert the gateway is NOT answering (/worlds is not a
#                           directory), proving the checks above passed without it.
#   SP_REQUIRE_BR=1|0       1 (default): openmw.{js,wasm,data} and openmw-demo.{js,data} must come back brotli-encoded to
#                           a browser that accepts br (the engine image ships the .br siblings).
#
# What it asserts, and why each one:
#   1. "/" is the chooser (launcher.html in chooser mode): `id="chooser"`, the Online card
#      (`id="card-online"`, "Morrowind Online") and, when single player is offered, the
#      Morrowind card (`id="card-sp"`). With singlePlayer off, a deployment whose "/" is the
#      sign-in page (`id="options"`) is fine too. NOTE: the chooser hides the Morrowind card in
#      the browser (from /worlds), so with singlePlayer off the static page still CONTAINS it;
#      only its absence from a Node-served "/" could be asserted, and nothing here relies on it.
#   2. index.html and /join (launcher.html): 200, text/html, COOP same-origin + COEP
#      require-corp (without both the engine refuses to start: SharedArrayBuffer is
#      unavailable); /launcher.html 200 (Caddy) or a redirect to "/" or /join (Node).
#   3. the engine the page names (index.html `__ENGINE_VER` -> e/<hash>/, or the root when
#      unstamped): openmw.js, openmw.wasm, openmw.data and their .br siblings 200; the right
#      content-type (javascript / application/wasm / application/octet-stream), also on the
#      brotli answer; CORP present (the isolated page may only load what allows it); the root
#      page files streamfs.js, storagealias.js (OT3-713), l10n.js (OT3-721), waitoverlay.js (OT3-482), spsaves.js, spmods.js, modlib.mjs, mods.html: 200, right type,
#      Cache-Control no-cache (never immutable), mods.html with COOP/COEP like the other pages.
#      OT3-1072: the same for the free demo's own package (index.html `__DEMO_VER` -> demo/<hash>/,
#      or the root when unstamped): openmw-demo.js and openmw-demo.data, now out of openmw.data.
#   4. index.html?nomw (the free demo) answers 200 with NO redirect, and is the game, not a
#      sign-in page.
#   5. retail game data is never handed to an anonymous visitor: /mwdata-manifest.json and
#      /mwdata/Morrowind.esm are not 200 without a verified session (docs/LEGAL.md).
set -uo pipefail

BASE="${1:?usage: sp-gate.sh <base-url>}"
BASE="${BASE%/}"
SP_EXPECT="${SP_EXPECT:-auto}"
SP_GATEWAY="${SP_GATEWAY:-any}"
SP_REQUIRE_BR="${SP_REQUIRE_BR:-1}"
CURL="${CURL:-curl}"
FAILED=0
pass() { echo "  ok   $1"; }
fail() { echo "  FAIL $1 -> $2"; FAILED=$((FAILED+1)); }
warn() { echo "  WARN $1 -> $2"; WARNED=$((WARNED+1)); }
WARNED=0
# Headers of a HEAD request (lowercased names), with optional extra curl args.
heads() { local u="$1"; shift; $CURL -s -I --max-time 20 "$@" "$u" | tr -d '\r' | sed 's/^\([^:]*\):/\L\1:/'; }
hval() { sed -n "s/^$2: *//p" <<<"$1" | head -1; }
status() { sed -n '1s/^HTTP\/[0-9.]* \([0-9]*\).*/\1/p' <<<"$1"; }

echo "==> single-player gate: $BASE (expect=$SP_EXPECT gateway=$SP_GATEWAY)"

# --- is single player offered? -----------------------------------------------------------
W=$($CURL -s --max-time 10 -w '\n%{http_code}' "$BASE/worlds")
W_CODE="${W##*$'\n'}"; W_BODY="${W%$'\n'*}"
GW_UP=0
if [ "$W_CODE" = 200 ] && grep -q '"worlds"' <<<"$W_BODY"; then GW_UP=1; fi
want="$SP_EXPECT"
if [ "$want" = auto ]; then
  if [ "$GW_UP" = 1 ] && tr -d ' ' <<<"$W_BODY" | grep -q '"singlePlayer":false'; then want=off; else want=on; fi
fi
if [ "$SP_GATEWAY" = down ]; then
  [ "$GW_UP" = 0 ] && pass "gateway is not answering (/worlds $W_CODE): the checks below run without it" \
    || fail "gateway down" "/worlds answered a directory; this run does not prove single player works without the gateway"
fi

# --- 1. the chooser ------------------------------------------------------------------------
ROOT=$($CURL -s --max-time 20 -w '\n%{http_code} %{redirect_url}' "$BASE/")
R_TAIL="${ROOT##*$'\n'}"; R_BODY="${ROOT%$'\n'*}"
if [ "${R_TAIL%% *}" != 200 ]; then
  fail "/ answers 200" "got '$R_TAIL'"
elif grep -q 'id="chooser"' <<<"$R_BODY" && grep -q 'id="card-online"' <<<"$R_BODY" && grep -q 'Morrowind Online' <<<"$R_BODY"; then
  pass "/ is the chooser with the Morrowind Online card"
  if [ "$want" = on ]; then
    grep -q 'id="card-sp"' <<<"$R_BODY" && pass "/ offers Morrowind (single player)" \
      || fail "/ offers Morrowind" "no card-sp on the chooser"
  else
    pass "single player is off ([setup] singlePlayer = false): Online is what is offered"
  fi
elif [ "$want" = off ] && grep -q 'id="options"' <<<"$R_BODY"; then
  pass "/ is the sign-in page (single player off)"
else
  fail "/ is the chooser" "neither the chooser (id=chooser, card-online) nor, with single player off, the sign-in page"
fi

# --- 2. the pages ----------------------------------------------------------------------------
# /join is launcher.html under its own path in every topology; /launcher.html itself is served
# by the engine container's Caddy and redirected (to "/" or /join) by the Node server.
for p in /index.html /join; do
  H=$(heads "$BASE$p")
  s=$(status "$H"); ct=$(hval "$H" content-type)
  if [ "$s" = 200 ] && grep -qi '^text/html' <<<"$ct"; then pass "$p 200 $ct"; else fail "$p" "status $s, content-type '$ct'"; fi
  grep -qi '^cross-origin-opener-policy: *same-origin' <<<"$H" || fail "$p COOP" "missing; the engine cannot start"
  grep -qi '^cross-origin-embedder-policy: *require-corp' <<<"$H" || fail "$p COEP" "missing; the engine cannot start"
done

H=$(heads "$BASE/launcher.html")
s=$(status "$H"); loc=$(hval "$H" location)
case "$s $loc" in
  "200 "|"302 /"|"302 /join") pass "/launcher.html reachable ($s${loc:+ -> $loc})" ;;
  *) fail "/launcher.html" "status $s${loc:+ -> $loc}" ;;
esac

# --- 3. the engine ---------------------------------------------------------------------------
IDX=$($CURL -s --max-time 20 "$BASE/index.html")
# OT3-3671: one reader for every gate (deploy/mp-health.py page_engine); it refuses a page that names none or two.
VER=$(python3 -I "$(dirname "$0")/../../deploy/mp-health.py" --page-engine <<<"$IDX" 2>&1) || { fail "engine version" "$VER"; VER=""; }
DIR=""
case "$VER" in ""|_*) DIR="" ;; *) DIR="e/$VER/" ;; esac
[ -z "$VER" ] || pass "engine version ${VER} (${DIR:-site root})"
# One served package file (<dir>/<name>): 200 with the right type, plain and brotli, CORP, .br sibling.
package_file() {
  local DIR="$1" f="$2" ctre u H s ct ce
  case "$f" in
    *.js) ctre='^(text|application)/javascript' ;;
    *.wasm) ctre='^application/wasm' ;;
    *) ctre='^application/octet-stream' ;;
  esac
  u="$BASE/$DIR$f"
  H=$(heads "$u" -H 'Accept-Encoding: identity')
  s=$(status "$H"); ct=$(hval "$H" content-type)
  if [ "$s" = 200 ] && grep -qiE "$ctre" <<<"$ct"; then pass "$DIR$f 200 $ct"; else fail "$DIR$f" "status $s, content-type '$ct'"; fi
  grep -qi '^cross-origin-resource-policy:' <<<"$H" || fail "$DIR$f CORP" "missing; the isolated page may refuse it"
  H=$(heads "$u" -H 'Accept-Encoding: br')
  s=$(status "$H"); ct=$(hval "$H" content-type); ce=$(hval "$H" content-encoding)
  if [ "$s" = 200 ] && grep -qiE "$ctre" <<<"$ct"; then
    if [ "$ce" = br ]; then pass "$DIR$f brotli ($ct)"
    elif [ "$SP_REQUIRE_BR" = 1 ]; then fail "$DIR$f brotli" "Accept-Encoding: br got content-encoding '$ce'"
    else pass "$DIR$f (no brotli; not required here)"; fi
  else
    fail "$DIR$f with Accept-Encoding: br" "status $s, content-type '$ct' (a .br answer must keep the base type)"
  fi
  H=$(heads "$u.br")
  s=$(status "$H")
  if [ "$s" = 200 ]; then pass "$DIR$f.br 200"
  elif [ "$SP_REQUIRE_BR" = 1 ]; then fail "$DIR$f.br" "status $s"
  else pass "$DIR$f.br absent (not required here)"; fi
}
for f in openmw.js openmw.wasm openmw.data; do package_file "$DIR" "$f"; done
# OT3-1072: the free demo's own package, where the page names it (index.html `__DEMO_VER` ->
# demo/<hash>/, or the root when unstamped). openmw.data no longer carries the demo, so ?nomw
# boots only if these two are served.
DVER=$(sed -n 's/.*var __DEMO_VER = "\([^"]*\)".*/\1/p' <<<"$IDX" | head -1)
if [ -z "$DVER" ]; then
  fail "demo version" "index.html names no __DEMO_VER: the ?nomw demo's package cannot be found"
else
  DDIR=""; case "$DVER" in _*) DDIR="" ;; *) DDIR="demo/$DVER/" ;; esac
  pass "demo package version ${DVER} (${DDIR:-site root})"
  for f in openmw-demo.js openmw-demo.data; do package_file "$DDIR" "$f"; done
fi
# Stable-named page files at the site root: 200, the right type, and NOT cached for a year
# (they keep their names across releases; "immutable" ran old scripts against new HTML).
# streamfs.js moved into the content-versioned engine directory (e/<hash>/, immutable by design);
# the page names where it loads it from, so the gate follows the page.
SFS=streamfs.js
if [ -n "$DIR" ] && grep -q "src=\"$DIR"'streamfs\.js' <<<"$IDX"; then
  H=$(heads "$BASE/${DIR}streamfs.js"); s=$(status "$H"); ct=$(hval "$H" content-type)
  if [ "$s" = 200 ] && grep -qiE '^(text|application)/javascript' <<<"$ct"; then pass "${DIR}streamfs.js 200 $ct (versioned, where the page loads it)"
  else fail "${DIR}streamfs.js" "status $s, content-type '$ct'"; fi
  SFS=""
fi
for f in $SFS storagealias.js l10n.js waitoverlay.js spsaves.js spmods.js modlib.mjs mods.html; do
  case "$f" in *.html) ctre='^text/html' ;; *) ctre='^(text|application)/javascript' ;; esac
  H=$(heads "$BASE/$f")
  s=$(status "$H"); ct=$(hval "$H" content-type); cc=$(hval "$H" cache-control)
  if [ "$s" = 200 ] && grep -qiE "$ctre" <<<"$ct"; then pass "$f 200 $ct"; else fail "$f" "status $s, content-type '$ct'"; fi
  if grep -qi 'immutable' <<<"$cc" || ! grep -qiE 'no-cache|no-store|max-age=0' <<<"$cc"; then
    # A CDN in front (Cloudflare: cf-ray) may replace the origin's no-cache with its own "Browser
    # Cache TTL" (max-age=14400 by default) on extensions it treats as static (.js, not .mjs/.html).
    # That is a CDN zone setting, not this deployment: warn and say which setting, keep failing on
    # anything immutable or on a bad header with no CDN in between.
    if grep -qi '^cf-ray:' <<<"$H" && grep -qiE '^max-age=[0-9]+$' <<<"$cc"; then
      warn "$f Cache-Control" "'$cc' through the CDN: set the zone's Browser Cache TTL to 'Respect Existing Headers' (the origin sends no-cache)"
    else
      fail "$f Cache-Control" "'$cc': a stable-named file must revalidate (no-cache)"
    fi
  fi
  case "$f" in *.html)
    grep -qi '^cross-origin-opener-policy: *same-origin' <<<"$H" || fail "$f COOP" "missing"
    grep -qi '^cross-origin-embedder-policy: *require-corp' <<<"$H" || fail "$f COEP" "missing" ;;
  esac
done

# --- 4. the free demo ------------------------------------------------------------------------
N=$($CURL -s --max-time 20 -w '\n%{http_code} %{redirect_url}' "$BASE/index.html?nomw")
N_TAIL="${N##*$'\n'}"; N_BODY="${N%$'\n'*}"
if [ "$N_TAIL" = "200 " ] && grep -q '__ENGINE_VER' <<<"$N_BODY" && ! grep -q 'id="options"' <<<"$N_BODY"; then
  pass "/index.html?nomw is the game, 200, no redirect"
else
  fail "/index.html?nomw" "got '$N_TAIL' (want '200 ' and the game page, never the sign-in page)"
fi

# --- 5. no retail data for an anonymous visitor ----------------------------------------------
for p in /mwdata-manifest.json /mwdata/Morrowind.esm; do
  c=$($CURL -s -o /dev/null -w '%{http_code}' --max-time 20 "$BASE$p")
  # One answer lost on the way is no reason to send a release back: anything but a refusal or the file itself is asked again.
  case "$c" in 4??|200) ;; *) sleep "${SP_RETRY_WAIT:-5}"; c=$($CURL -s -o /dev/null -w '%{http_code}' --max-time 20 "$BASE$p") ;; esac
  # OT3-3655: only a refusal is a refusal. No answer (000) says nothing; a 5xx is one only while the gateway, whose files they are, is away.
  case "$c$GW_UP" in
    4???) pass "$p refused to an anonymous visitor ($c)" ;;
    5??0) pass "$p not served: the gateway is away ($c)" ;;
    200?) fail "$p" "served to an anonymous visitor: retail data must not be public" ;;
    *) fail "$p" "got $c, neither served nor refused: nobody can say whether retail data is public" ;;
  esac
done

[ "$FAILED" -eq 0 ] && { echo "==> single-player gate passed$([ "$WARNED" = 0 ] || echo " ($WARNED warning(s))")"; exit 0; }
echo "==> single-player gate: $FAILED check(s) failed${WARNED:+, $WARNED warning(s)}"; exit 1
