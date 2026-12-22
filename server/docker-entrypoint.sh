#!/bin/sh
# Copyright (C) 2025-2026 Virtastic - https://virtastic.app
# SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
#
# Starts the multiplayer server: dist/gateway.mjs, which starts and supervises the one world
# (vvardenfell) inside THIS container. That is the only program this image runs (OT3-299).
#
# There used to be a second, "single" start mode (dist/server.mjs alone, without the gateway),
# picked by OMW_DEFAULT_MODE or a <data>/.mode marker the v1 setup wizard wrote. It is gone: a
# stale .mode file is ignored (and logged), and OMW_DEFAULT_MODE is no longer read. Something
# that genuinely needs a world server on its own (the capacity/isolation soak, the restore
# drill) passes the command explicitly, e.g.
#   docker run <image> node dist/server.mjs --data /data --port 8080
# which the "command" rule below runs verbatim, after the ownership repair and privilege drop.
set -e

# A COMMAND PASSED TO `docker run` RUNS INSTEAD OF THE SERVER.
#
# This image had no ENTRYPOINT until the mode switch landed, so `docker run <image> node
# /bots/healthcheck.mjs ...` simply replaced the CMD and ran node. With an entrypoint those
# words arrive here as "$@" instead, and the branches below append them to the server's own
# argument list — so the protocol health check in .github/workflows/deploy-mp.yml handed
# `node /bots/healthcheck.mjs` to the gateway as positional arguments and parseArgs killed it.
# Caught by that check on a real production deploy; the server itself was up and serving.
#
# The ordinary docker idiom: anything that is not a flag is a command to exec verbatim. Flags
# (and no arguments at all) fall through and are forwarded to the gateway,
# which is what the compose files rely on.
# OT3-713: every variable here is OPENTES3_<NAME>, with the old OMW_<NAME> still read. The new
# name wins; blank counts as unset for both (`:-`). The images bake their defaults under the OLD
# names (ENV OMW_RUN_AS, OMW_HEAP_MB in the Dockerfiles), so an operator's OPENTES3_ value always
# beats a baked default and an operator's OMW_ value replaces it as it always did. Same rule as
# src/envnames.ts.
DATA="${OPENTES3_DATA:-${OMW_DATA:-/data}}"

# ------------------------------------------------------------------ ownership repair
#
# THE TWO IMAGES DO NOT AGREE ON A UID.
#
# server/Dockerfile (the plain server image, used for local tests) runs as `node` (uid 1000,
# from the node base); server/Dockerfile.simpeer (the gateway + sim peer image that production
# runs as the opentes3-mp container) runs as `app` (uid 1001, from useradd on ubuntu). A data
# directory written by one, then mounted into the other, became unreadable: the server died on
# EACCES opening /data/blob-secret, which reads like a corrupt install rather than a uid
# change. Renumbering either image would have broken whichever data dirs already existed
# owned the other way, including production's.
#
# So the uid is made not to matter. Each image names its own runtime user in OMW_RUN_AS (an operator
# may override it as OPENTES3_RUN_AS) and
# starts as root; this repairs ownership when it is actually wrong, then drops privileges for
# good. Recursive chown only when the top of the tree is already wrong -- /data/gamedata is
# thousands of files and hundreds of megabytes, and paying for that on every boot to change
# nothing is not free.
#
# The drop must EXEC, never fork: this process is PID 1, and the dashboard's restart button
# works by the server exiting cleanly on SIGTERM. `su` would fork and swallow the signal.
RUN_AS="${OPENTES3_RUN_AS:-${OMW_RUN_AS:-}}"
if [ -n "$RUN_AS" ] && [ "$(id -u)" = "0" ]; then
  WANT_UID="$(id -u "$RUN_AS" 2>/dev/null || echo '')"
  WANT_GID="$(id -g "$RUN_AS" 2>/dev/null || echo '')"
  if [ -n "$WANT_UID" ]; then
    # EACH MOUNT IS CHECKED ON ITS OWN. gamedata can be a SEPARATE bind (the retail Data Files
    # at /data/gamedata), so its ownership is independent of /data's. Testing only the top of
    # /data skipped the repair whenever /data happened to be right, and left the game files
    # owned by the other uid. They stay world-READABLE, so nothing looked broken -- until a
    # WRITE, and the dashboard's game-file upload lands in exactly that directory. (Production
    # mounts gamedata read-only; the chown below is best effort and only logs a failure.)
    #
    # $DATA/caddy likewise: the server writes a generated Caddyfile there at boot
    # (net/admin/caddy-config.ts). v2 production does not read it -- the engine container's
    # Caddy and the edge Caddy front the gateway -- but the write must not fail EACCES on a
    # directory Docker created as root, so it is created here first.
    #
    # /client too: an optional mount of the player app (play/). v2 production serves the
    # player app from the engine container, so it is usually absent and skipped.
    mkdir -p "$DATA/caddy" 2>/dev/null || true
    for d in "$DATA" "$DATA/gamedata" "$DATA/caddy" "${OPENTES3_CLIENT:-${OMW_CLIENT:-/client}}"; do
      # Plain `if`, not `[ x = y ] && continue`: this script runs under `set -e`, where a
      # bare AND-OR list whose test fails is the classic way to exit a shell by accident.
      if [ ! -d "$d" ]; then continue; fi
      HAVE_UID="$(stat -c %u "$d" 2>/dev/null || echo '')"
      if [ -z "$HAVE_UID" ] || [ "$HAVE_UID" = "$WANT_UID" ]; then continue; fi
      echo "{\"event\":\"entrypoint.chown\",\"dir\":\"$d\",\"from\":$HAVE_UID,\"to\":$WANT_UID}"
      # Best effort: a read-only mount is a legitimate deployment, and the server reports an
      # unwritable data dir far better than a failed chown does.
      chown -R "$WANT_UID:$WANT_GID" "$d" 2>/dev/null || echo "{\"event\":\"entrypoint.chown_failed\",\"dir\":\"$d\"}"
    done
    # Re-enter this script as the runtime user. The second pass sees a non-root id and falls
    # straight through to the gateway start below.
    if command -v su-exec >/dev/null 2>&1; then
      exec su-exec "$WANT_UID:$WANT_GID" "$0" "$@"
    elif command -v setpriv >/dev/null 2>&1; then
      exec setpriv --reuid="$WANT_UID" --regid="$WANT_GID" --clear-groups -- "$0" "$@"
    elif command -v gosu >/dev/null 2>&1; then
      exec gosu "$WANT_UID:$WANT_GID" "$0" "$@"
    else
      echo "{\"event\":\"entrypoint.no_privilege_drop\",\"note\":\"no su-exec/setpriv/gosu; STAYING ROOT\"}" >&2
    fi
  fi
fi

# A COMMAND PASSED TO `docker run` RUNS INSTEAD OF THE SERVER. Placed after the drop above so
# it runs as the runtime user too, exactly as it did when the image pinned USER.
case "${1:-}" in
  '' | -*) ;;
  *) exec "$@" ;;
esac
# OT3-299: the single mode is gone. A marker left by an older image says nothing any more;
# say so once rather than silently ignoring a file an operator may think still matters.
if [ -f "$DATA/.mode" ]; then
  echo "{\"event\":\"entrypoint.mode_marker_ignored\",\"file\":\"$DATA/.mode\",\"note\":\"the container always runs the gateway; the file can be deleted\"}"
fi

# Heap cap well under the compose mem_limit so the process degrades (GC pressure) rather
# than getting OOM-killed mid-flush.
HEAP="${OPENTES3_HEAP_MB:-${OMW_HEAP_MB:-256}}"

# The gateway supervises the world process, so it takes --worlds (where world data dirs go),
# --shared (the one dir holding accounts and config that every world reads) and --base-port
# (the range it allocates world ports from). It has no --data at all; passing one makes it exit
# on an unknown option. SERVER_PORT is the port a hosting panel allocates.
echo "{\"event\":\"entrypoint.mode\",\"mode\":\"gateway\"}"
exec node --max-old-space-size="$HEAP" dist/gateway.mjs \
  --worlds "$DATA/worlds" --shared "$DATA" \
  --port "${OPENTES3_PORT:-${OMW_PORT:-${SERVER_PORT:-8080}}}" --base-port "${OPENTES3_BASE_PORT:-${OMW_BASE_PORT:-9000}}" "$@"
