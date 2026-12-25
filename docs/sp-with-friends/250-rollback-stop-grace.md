# 250: a deploy rollback recreated the live containers with docker's 10 s stop grace

- **Where:** `deploy/deploy-compose.sh` `rollback()`; the world's shutdown (`server/src/server.ts` `close()`, `server/src/gateway/main.ts` `shutdown()`).
- **What:** step 4 stops both projects with `stop -t $STOP_GRACE` (60 s) so the gateway can give each world its 20 s drain (`WorldSupervisor.STOP_GRACE_MS`) and the world can flush every store. A rollback (a failed health wait, host gate or mp-health probe) went straight to `docker compose up -d` on containers running the NEW build. Recreating a running container stops it with the compose file's `stop_grace_period`, docker's default 10 s when none is set, then SIGKILL.
- **Who:** every player on the new build when its gates fail. The gates run after the health wait, and clients redial within a second, so friends are back in the world by then.
- **Lost on a kill mid-close:** the last sweep's positions and `sweep`-mode state, the cell docs since the last 45 s sweep, the resume tickets, downed, departures, refusals and dropped-talk files written at the very end of `close()`.
- **Severity:** medium (only on a failed deploy, but then for everyone online).
- **Reproduce:** a deploy whose host gate fails, with players online and a slow disk; or read the calls in `deploy-rollback.test.ts`: before the fix there is no `stop` between the gate and the rollback's `up -d`.
- **Fix (OT3-1700):** `rollback()` stops the peer and engine projects with `-t $STOP_GRACE` before `up_both`.
- **Proof:** `server/test/deploy-rollback.test.ts` (the failed-host-gate case: a `compose ... stop -t 60` before the rollback's `up -d`; fails before). No rebake or rebuild: a deploy-script change.
- **Not changed:** the VPS compose files' `stop_grace_period` (not in the repo); worth setting to 60 s there too, so a hand `docker compose up -d` with a new image cannot kill a draining world (maintainer's call).
