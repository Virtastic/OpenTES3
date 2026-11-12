#!/usr/bin/env bash
# STALE (OT3-278), kept as a recipe and NOT rewritten. For the v2 compose layout use
# deploy/deploy-compose.sh (and deploy/build-prod.sh for the images). Assumptions below that no
# longer hold:
#   - it runs as a Jenkins stage on every green build: Jenkins is retired (CLAUDE.md);
#   - TEST_HOST/SSH_KEY from ci/jenkins/config.env as user@host + key path, not an ssh alias;
#   - containers are started with `docker run` on one network (NETWORK=omw-test) with a
#     side-port candidate, not two compose projects in their own directories;
#   - no pre-deploy data backup at all: a rollback here restores images only and has nothing
#     to restore data from;
#   - the edge has no CDN (host-gate.sh's old notes); v2 now sits behind a CDN with an origin
#     certificate (deploy/edge/README.md).
# Ship a locally-built image to the test app server and restart it there.
#
# Usage: deploy-test.sh engine|server
#
# Normally you do NOT run this by hand: it is the last stage of both Jenkins pipelines
# (ci/jenkins/Jenkinsfile.engine and .server), and it runs on every green build. There is no
# build-without-deploy, because an image that was never deployed has never been tested.
#
# TEST_HOST and SSH_KEY are resolved HERE, on the build server, inside the Jenkins container
# -- not on a laptop. An ssh alias from somebody's ~/.ssh/config and a key path under their
# home directory cannot resolve in that container, so config.env must carry a user@host and a
# key the container can actually read ($HOME/.ssh/id_ed25519 works in both places). Getting
# this wrong does not fail loudly: deploys keep working when run by hand and fail only from
# Jenkins, so the job quietly stops being used and images start being built by hand instead.
#
# No registry: `docker save | ssh docker load` over the LAN is fast enough and is one less
# moving part. If deploys get slow enough to annoy, stand up a registry on the build server.
set -euo pipefail

WHAT="${1:?usage: deploy-test.sh engine|server}"

# Deployment values come from ci/jenkins/config.env (gitignored — this repo is public).
# Environment wins, so a CI job can override without touching the file.
_cfg="$(dirname "$0")/config.env"
# shellcheck disable=SC1090
[ -f "$_cfg" ] && . "$_cfg"
TEST_HOST="${TEST_HOST:?set TEST_HOST in ci/jenkins/config.env (see config.env.example)}"
SSH_KEY="${SSH_KEY:?set SSH_KEY in ci/jenkins/config.env (see config.env.example)}"
SSH="ssh -i $SSH_KEY -o BatchMode=yes -o StrictHostKeyChecking=accept-new"

# Both containers share a user-defined network so Caddy can reach the gateway by container
# name. The default bridge has no DNS, so this is not optional once the engine proxies /ws.
NETWORK="${NETWORK:-omw-test}"

case "$WHAT" in
  engine)
    TAG="${TAG:-morrowind:test}"; NAME=morrowind-test; PORT=8080
    # The engine image is self-contained: caddy + deploy/Caddyfile, which already sets the
    # COOP/COEP/CORP headers the engine needs. No extra proxy required to smoke-test it.
    #
    # mwdata is NOT in the image (.dockerignore excludes it - it is shipped/mounted separately).
    # index.html fetches /mwdata/{Morrowind,Tribunal,Bloodmoon}.esm, so without this mount you get
    # a working launcher that can only run the ?nomw demo. Staged once on the test server; the
    # .br siblings must be alongside the raw files for brotli negotiation.
    #
    # /srv/data carries the optional streamed performance pack (openmw-web-assets.bsa, the
    # MOP + Project Atlas build). mountAssetPack() probes moddata/ then data/ and continues
    # without it if neither answers, so this mount is what turns it on for the test site.
    #
    # MP_UPSTREAM points the Caddyfile's /ws + /auth proxy at the gateway container, which is
    # named per-environment (openmw-mp in production, openmw-mp-test here).
    # NO /srv/mwdata MOUNT. Caddy serves everything under /srv, so staging retail Morrowind
    # there published it: /mwdata/Morrowind.bsa and friends were downloadable by anyone, with
    # no launcher, no sign-in and no gate. Nothing in the code decided that — the files being
    # present was the whole cause, which is why production (which never mounted it) was clean.
    #
    # Testing does not need it: ?nomw runs the example world, ?src=local runs a folder from
    # this machine, and multiplayer streams from the player's own locker. Re-adding this mount
    # re-publishes the game.
    RUN_ARGS="-p ${PORT}:8080 \
      -v /opt/morrowind-test/data:/srv/data:ro -e MP_UPSTREAM=openmw-mp-test:8080"
    HEALTH_PATH="/"
    ;;
  server)
    TAG="${TAG:-openmw-mp:tier2}"; NAME=openmw-mp-test; PORT=
    # ONE public port. The gateway (dist/gateway.mjs) fronts the world directory, SSO and the
    # locker; per-world server processes get internal ports from --base-port 9000 and are never
    # published. /data/gamedata must hold real game data or the sim peer will not start.
    # S3/locker credentials come from the environment, never from a config file (see the
    # [locker] comment in config.default.toml). Staged once at /opt/openmw-mp-test/data/s3.env,
    # mode 600, outside the repo. The locker stays disabled until [locker].endpoint and
    # .bucket are also set in config.toml - creds alone are not enough.
    #
    # NO published host port. The gateway is reached only through the engine container's Caddy
    # on :8080, same origin as the game — a second public port is a second address to get
    # wrong, and the client never had a way to use it.
    RUN_ARGS="-v /opt/openmw-mp-test/data:/data --env-file /opt/openmw-mp-test/data/s3.env"
    HEALTH_PATH="/healthz"
    ;;
  *) echo "unknown target: $WHAT (expected engine|server)"; exit 2 ;;
esac

# OPTIONAL, OFF BY DEFAULT: the real proof that single player works is a browser reaching the
# first frame. The test host has no browser, so this runs HERE (the build machine, which has
# the images and the harness) before anything is shipped: harness scenario s300 boots the
# chooser -> Morrowind -> demo on the engine image being deployed. It needs play/mwdata and the
# harness image, takes minutes, and s300 currently SKIPs (mp-harness.mjs has no rawPath yet),
# which the harness reports as a failure unless OMW_ALLOW_SKIP=1. The exact command it runs:
#   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 SCENARIOS=s300 \
#     LOG=wasm-build/harness-out/sp-gate.log bash ci/jenkins/run-harness.sh
if [ "${SP_BROWSER_GATE:-0}" = 1 ] && [ "$WHAT" = engine ]; then
  echo "==> browser gate: s300 (single player from the front page) on $TAG"
  if ! SRC="${SRC:-$PWD}" HOST_SRC="${HOST_SRC:-$PWD}" ENGINE_TAG="$TAG" SCENARIOS=s300 \
      LOG="${SP_BROWSER_LOG:-wasm-build/harness-out/sp-gate.log}" bash "$(dirname "$0")/run-harness.sh"; then
    echo "FAILED: the browser gate (s300) did not reach the first frame; nothing was shipped."
    exit 1
  fi
fi

echo "==> shipping $TAG to $TEST_HOST"
docker save "$TAG" | $SSH "$TEST_HOST" 'docker load'

# --- candidate on a side port (OT3-117) ---------------------------------------------------
# The new image runs NEXT TO the live one first, under $NAME-next, and has to pass the same
# gates (front page, /healthz, the WS handshake) before it is allowed anywhere near the live
# name and port. A broken image is removed here and the live container is never touched.
#
# engine: published on SIDE_PORT (default 18080) instead of $PORT; its Caddy proxies /ws, /w
#         and /auth to the LIVE gateway, which is what it will do after the swap too.
# server: no published port (as live). It must NOT share the live data dir: two gateways on
#         the same SQLite stores at once is how you corrupt them. It gets a scratch copy of
#         the small state (config.toml, s3.env, peer-password, stores) with gamedata bind-mounted
#         read-only on top, and the copy is thrown away after the gate.
CAND="${NAME}-next"
SIDE_PORT="${SIDE_PORT:-18080}"
CAND_DATA=/opt/openmw-mp-test/candidate-data
case "$WHAT" in
  engine) CAND_ARGS="-p ${SIDE_PORT}:8080 ${RUN_ARGS/-p ${PORT}:8080/}" ;;
  server) CAND_ARGS="-v ${CAND_DATA}:/data -v /opt/openmw-mp-test/data/gamedata:/data/gamedata:ro \
            --env-file /opt/openmw-mp-test/data/s3.env" ;;
esac

# start_container NAME IMAGE ARGS: graceful stop of whatever runs under NAME, then run IMAGE.
start_container() {
  local name="$1" image="$2" args="$3"
  $SSH "$TEST_HOST" "
  set -e
  sudo mkdir -p /opt/openmw-mp-test/data /opt/morrowind-test/data 2>/dev/null || true
  docker network create $NETWORK >/dev/null 2>&1 || true
  # STOP IT PROPERLY FIRST. `docker rm -f` is SIGKILL, and this server has a real graceful
  # shutdown that SIGKILL throws away: on SIGTERM it disconnects every player with the
  # SessionDisconnect code SHUTDOWN and flushes its stores (main.ts, server.ts:1327,
  # gateway/main.ts gives the world processes a moment to do it).
  #
  # Both halves of that matter. SHUTDOWN is the one disconnect code the client treats as
  # TRANSIENT -- net.lua reconnects through it instead of dropping the player into a modal --
  # so a killed server ejects everyone where a stopped one does not. And an unflushed store
  # loses whatever was written since the last checkpoint, which on this project means
  # character state, and we have spent enough of today on characters that lost their stats.
  #
  # 45s matches docker-compose stop_grace_period (worlds 20 s + gateway close, OT3-128) and is
  # still short enough that a wedged process does not stall a deploy;
  # docker escalates to SIGKILL by itself after it.
  docker stop --time 45 $name >/dev/null 2>&1 || true
  docker rm -f $name >/dev/null 2>&1 || true
  # Run as whoever owns the staged data dir. config.toml and s3.env are mode 600, so a
  # container whose user does not match cannot read them and dies at loadConfig(). The
  # image's own user is NOT a safe assumption: the legacy alpine image ran as uid 1000 and
  # happened to match, while the real (debian) image runs as uid 1001 and does not. Deriving
  # it means restaging the data under a different owner cannot silently break the deploy.
  USER_FLAG=''
  if [ '$WHAT' = 'server' ]; then USER_FLAG=\"--user \$(stat -c '%u:%g' /opt/openmw-mp-test/data)\"; fi
  docker run -d --name $name --restart unless-stopped --network $NETWORK \$USER_FLAG $args $image >/dev/null
"
}

# probe NAME PORT PATH -> HTTP status. A published port is probed from the host; an
# unpublished container from inside the network.
probe() {
  local name="$1" port="$2" path="$3"
  if [ -n "$port" ]; then
    $SSH "$TEST_HOST" "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://localhost:${port}${path}" || echo 000
  else
    $SSH "$TEST_HOST" "docker run --rm --network $NETWORK curlimages/curl:latest -s -o /dev/null -w '%{http_code}' --max-time 10 http://${name}:8080${path}" || echo 000
  fi
}

# wait_healthy NAME PORT: up to 60 s for HEALTH_PATH to answer 200.
wait_healthy() {
  local code
  for _ in $(seq 1 30); do
    code=$(probe "$1" "$2" "$HEALTH_PATH")
    [ "$code" = "200" ] && return 0
    sleep 2
  done
  return 1
}

# OT3-293: SINGLE-PLAYER GATES. Every deployment also serves single player (the "Morrowind"
# card on the front page runs entirely in the browser), so a deploy that breaks it fails like
# any other gate. sp-gate.sh is curl-only and runs ON the test host, piped over ssh:
#   sp_gate <base> [ENV=VALUE ...]  -> its exit status (see sp-gate.sh for every assertion).
# SP_GATE=0 skips them (an escape hatch, like leaving SMOKE_URL empty; default on).
SP_GATE="${SP_GATE:-1}"
NOGW="${NAME}-nogw"
NOGW_PORT="${NOGW_PORT:-$((SIDE_PORT + 1))}"
sp_gate() {
  local base="$1"; shift
  # shellcheck disable=SC2029
  $SSH "$TEST_HOST" "env $* bash -s -- $base" < "$(dirname "$0")/sp-gate.sh"
}

# gate_nogw: the ENGINE CANDIDATE ALONE, with no gateway behind it. A second short-lived copy
# of the candidate on NOGW_PORT whose Caddy proxies to a closed port (MP_UPSTREAM=127.0.0.1:9),
# so every gateway path answers 502: the chooser, the engine files and ?nomw must still work.
# This is what "single player keeps working during a gateway restart or maintenance window"
# means, proved without stopping the live gateway (the side-port phase never touches live).
gate_nogw() {
  local code ok=1
  start_container "$NOGW" "$TAG" "-p ${NOGW_PORT}:8080 -v /opt/morrowind-test/data:/srv/data:ro -e MP_UPSTREAM=127.0.0.1:9"
  for _ in $(seq 1 30); do
    code=$($SSH "$TEST_HOST" "curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://localhost:${NOGW_PORT}/" || echo 000)
    [ "$code" = 200 ] && break
    sleep 2
  done
  if [ "$code" != 200 ]; then echo "    FAIL engine without a gateway: / never answered 200 ($code)"; ok=0
  elif ! sp_gate "http://localhost:${NOGW_PORT}" SP_GATEWAY=down SP_EXPECT=on; then ok=0; fi
  $SSH "$TEST_HOST" "docker stop --time 10 $NOGW >/dev/null 2>&1; docker rm -f $NOGW >/dev/null 2>&1; true" || true
  [ "$ok" = 1 ]
}

# gate_candidate: front page / healthz / WS handshake against $CAND. An empty /worlds is a
# valid state (all worlds are player-created), exactly as smoke-test.sh treats it.
gate_candidate() {
  local port=""; [ "$WHAT" = engine ] && port="$SIDE_PORT"
  local failed=0 c wid ws worlds
  if ! wait_healthy "$CAND" "$port"; then
    echo "    FAIL $HEALTH_PATH never answered 200"; return 1
  fi
  echo "    ok   $HEALTH_PATH 200"
  if [ "$WHAT" = engine ]; then
    c=$(probe "$CAND" "$port" "/index.html")
    [ "$c" = 200 ] && echo "    ok   /index.html 200" || { echo "    FAIL /index.html $c"; failed=1; }
    # OT3-293: the candidate's single player, behind the live gateway, then with none at all.
    if [ "$SP_GATE" != 0 ]; then
      sp_gate "http://localhost:${port}" || failed=1
      gate_nogw || failed=1
    fi
  fi
  local base
  if [ -n "$port" ]; then base="curl"; url="http://localhost:${port}"
  else base="docker run --rm --network $NETWORK curlimages/curl:latest"; url="http://${CAND}:8080"; fi
  worlds=$($SSH "$TEST_HOST" "$base -s --max-time 10 $url/worlds" || true)
  wid=$(sed -n 's/.*"id":"\([^"]*\)".*/\1/p' <<<"$worlds" | head -1)
  if [ -n "$wid" ]; then
    ws=000
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      ws=$($SSH "$TEST_HOST" "$base -s -o /dev/null -w '%{http_code}' --max-time 10 --http1.1 \
            -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
            -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' $url/w/$wid" || echo 000)
      [ "$ws" = 101 ] && break
      sleep 3
    done
    [ "$ws" = 101 ] && echo "    ok   /w/$wid upgrades (101)" || { echo "    FAIL /w/$wid got $ws"; failed=1; }
  elif tr -d ' ' <<<"$worlds" | grep -q '"worlds":\[\]'; then
    echo "    ok   /worlds empty (worlds are made on demand) - WS handshake not exercised"
  else
    echo "    FAIL /worlds did not answer a directory: ${worlds:0:120}"; failed=1
  fi
  return "$failed"
}

drop_candidate() {
  $SSH "$TEST_HOST" "docker stop --time 10 $CAND >/dev/null 2>&1; docker rm -f $CAND >/dev/null 2>&1; \
    docker rm -f $NOGW >/dev/null 2>&1; \
    [ '$WHAT' = server ] && sudo rm -rf $CAND_DATA; true" || true
}

echo "==> candidate $CAND"
if [ "$WHAT" = server ]; then
  # Copy the small state, not the game: gamedata is mounted read-only over it.
  $SSH "$TEST_HOST" "sudo rm -rf $CAND_DATA && sudo rsync -a --exclude=/gamedata --exclude=/locker-blobs \
    /opt/openmw-mp-test/data/ $CAND_DATA/"
fi
start_container "$CAND" "$TAG" "$CAND_ARGS"
if ! gate_candidate; then
  echo "FAILED: candidate $TAG did not pass the pre-swap gates; the live $NAME was not touched."
  $SSH "$TEST_HOST" "docker logs --tail 40 $CAND" || true
  drop_candidate
  exit 1
fi
drop_candidate

# --- remember what was live, so a failed swap can undo itself (OT3-121) -------------------
# The image the live container is running RIGHT NOW (by id, not by tag: $TAG was just
# overwritten by `docker load`) is tagged <repo>:prev before the swap. If any post-swap gate
# fails, rollback() puts that image back under the live name and the deploy exits non-zero.
PREV_TAG="${PREV_TAG:-${TAG%:*}:prev}"
PREV_ID=$($SSH "$TEST_HOST" "docker inspect -f '{{.Image}}' $NAME 2>/dev/null" || true)
if [ -n "$PREV_ID" ]; then
  $SSH "$TEST_HOST" "docker tag $PREV_ID $PREV_TAG"
  echo "==> live $NAME image ${PREV_ID:0:19} tagged $PREV_TAG (rollback target)"
else
  echo "==> no live $NAME container; nothing to roll back to if the swap fails"
fi

# rollback REASON...: log loudly, restore $PREV_TAG under $NAME, exit non-zero either way.
# exit 1 = the new image failed and the previous one is back and healthy;
# exit 3 = the new image failed AND the rollback did not come up healthy (site is down).
rollback() {
  echo "FAILED: $*"
  $SSH "$TEST_HOST" "docker logs --tail 40 $NAME" 2>&1 || true
  if [ -z "$PREV_ID" ]; then
    echo "ROLLBACK: impossible, there was no previous $NAME container. $NAME is left running $TAG."
    exit 1
  fi
  echo "==> ROLLBACK: restoring $NAME to $PREV_TAG (${PREV_ID:0:19})"
  start_container "$NAME" "$PREV_TAG" "$RUN_ARGS"
  if wait_healthy "$NAME" "$PORT"; then
    echo "ROLLBACK: OK. $NAME is back on $PREV_TAG and healthy; $TAG was NOT deployed."
    exit 1
  fi
  echo "ROLLBACK: FAILED. $NAME on $PREV_TAG did not become healthy either. THE SITE IS DOWN."
  $SSH "$TEST_HOST" "docker logs --tail 40 $NAME" 2>&1 || true
  exit 3
}

echo "==> swapping $NAME to $TAG"
start_container "$NAME" "$TAG" "$RUN_ARGS"

echo "==> health check"
HEALTHY=0
for i in $(seq 1 30); do
  # The gateway has no published port now, so probe it from inside the network rather than
  # from the host. The engine still answers on its published port.
  if [ -n "$PORT" ]; then
    code=$($SSH "$TEST_HOST" "curl -s -o /dev/null -w '%{http_code}' http://localhost:${PORT}${HEALTH_PATH}" || echo 000)
  else
    code=$($SSH "$TEST_HOST" "docker run --rm --network $NETWORK curlimages/curl:latest -s -o /dev/null -w '%{http_code}' http://${NAME}:8080${HEALTH_PATH}" || echo 000)
  fi
  if [ "$code" = "200" ]; then
    echo "    $NAME healthy (HTTP $code)${PORT:+ on port $PORT}"
    HEALTHY=1
    break
  fi
  sleep 2
done

if [ "$HEALTHY" = "1" ]; then
  if [ "$WHAT" = "server" ]; then
    # Server-authoritative NPCs are the deployment, not an optional mode, so assert on the
    # logs rather than trusting a 200 from /healthz — the gateway answers /healthz happily
    # while the per-world process crash-loops underneath it.
    #
    # What must be true is NOT "a peer is running": peers spawn lazily, only once a human is
    # in the world, so an idle server correctly has none and demanding one fails every deploy
    # to an empty server. What must be true is that the peer is not DYING. It crash-looped for
    # a long time — two seconds up, twenty seconds down, forever, never once reaching ready —
    # while the old gate reported success because it only asked whether the binary could be
    # spawned. So: a crash is fatal, silence is fine, and ready is the happy case.
    PEER=$($SSH "$TEST_HOST" "docker logs $NAME 2>&1 | grep -m1 'simpeer.ready\"'" || true)
    PEERCRASH=$($SSH "$TEST_HOST" "docker logs $NAME 2>&1 | grep 'simpeer.crashed' | tail -1" || true)
    SPAWNABLE=$($SSH "$TEST_HOST" "docker logs $NAME 2>&1 | grep -m1 'simpeer.ready_to_spawn'" || true)

    # NO WORLD AT BOOT IS THE ONLY STATE NOW. Public worlds are gone (Solo/Party model):
    # every world is created by a player, so an idle gateway correctly runs none and
    # simpeer.ready_to_spawn is silent until someone joins. Silence is therefore fine as
    # long as the GATEWAY itself came up; a crash line stays fatal below. The old
    # "publicEnabled":false probe matched a log line the world-model collapse deleted.
    GWUP=$($SSH "$TEST_HOST" "docker logs $NAME 2>&1 | grep -m1 '\"event\":\"gateway.start\"'" || true)
    if [ -z "$SPAWNABLE" ] && [ -n "$GWUP" ]; then
      echo "    no world runs at boot (all worlds are player-created) - peer capability not exercised here"
    elif [ -z "$SPAWNABLE" ]; then
      echo "        Check the image was built from server/Dockerfile.simpeer (the alpine"
      echo "        server/Dockerfile has NO peer binary), and that /data/gamedata contains Morrowind.esm."
      rollback "the server cannot spawn a sim peer at all"
    fi
    if [ -n "$PEERCRASH" ]; then
      # The crash line now carries the peer's own fatal output, so this says WHY.
      echo "    $PEERCRASH"
      echo "        NPCs are unsimulated and cell authority flaps (rubber-banding after entering a world)."
      rollback "the sim peer is crashing"
    fi
    if [ -n "$PEER" ]; then
      echo "    sim peer active - server-authoritative NPCs"
    else
      echo "    sim peer spawnable, none running (expected: peers start when a player arrives)"
    fi

    # A crash-looping world process still leaves the gateway healthy, so catch it explicitly.
    if [ "${CRASH:-0}" -gt 0 ]; then
      echo "    NOTE: $CRASH world.crashed event(s) in the log — check [server].password is set."
    fi
  fi

  # The serving CONTRACT, not just liveness. A container answering 200 tells you nothing about
  # whether a player can sign in and reach a world: every check in smoke-test.sh is a bug that
  # shipped green. Run it against the public origin, because half the contract (TLS, the edge
  # forwarding X-Forwarded-Proto, the launcher gate) only exists out there.
  SMOKE_URL="${SMOKE_URL-}"   # empty = skip the gate; see config.env.example
  if [ -n "$SMOKE_URL" ]; then
    echo "==> contract check against $SMOKE_URL"
    if ! "$(dirname "$0")/smoke-test.sh" "$SMOKE_URL"; then
      rollback "the deploy is live but does not satisfy the serving contract at $SMOKE_URL"
    fi
  fi
  # OT3-293: single player on the LIVE engine (port 8080 on the test host, the engine
  # container either way): after an engine swap it is the new image; after a server swap it
  # proves the new gateway did not take the front page or the singlePlayer switch with it.
  # A failure rolls back like every other post-swap gate.
  if [ "$SP_GATE" != 0 ]; then
    echo "==> single-player gate (live engine on :8080)"
    if ! sp_gate "http://localhost:8080"; then
      rollback "the single-player gate failed on the live engine after swapping $NAME"
    fi
  fi
  # OT3-111: both public hosts. The edge Caddy (no CDN, nothing to purge) serves the game at
  # PUBLIC_HOST and 301s APEX_HOST to it. Empty PUBLIC_HOST = skip, as for SMOKE_URL.
  PUBLIC_HOST="${PUBLIC_HOST-}"; APEX_HOST="${APEX_HOST-}"
  if [ -n "$PUBLIC_HOST" ]; then
    echo "==> host gate: $PUBLIC_HOST${APEX_HOST:+ (+ $APEX_HOST redirect)}"
    if ! "$(dirname "$0")/host-gate.sh" "$PUBLIC_HOST" "$APEX_HOST"; then
      rollback "the public host gate failed for $PUBLIC_HOST${APEX_HOST:+ / $APEX_HOST}"
    fi
  fi
  exit 0
fi

rollback "$NAME did not become healthy on $TAG"

