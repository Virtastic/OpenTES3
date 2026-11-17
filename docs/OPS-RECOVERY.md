# Recovery and uptime runbook (OT3-397)

One host, no failover. What stands between a host failure and a lost world is: a backup that
ships off the box, a restore you have actually run, and a probe that does not live on the host.
None of this touches the VPS by itself; each step is run by the operator.

## 1. Backups ship off the box (hourly)
`server/README.md` "Backups": the cron line with `--ship 'rclone copy {} offsite:openmw-backups/'`.
`--ship` also uploads `erasures.jsonl` (see PRIVACY.md, OT3-396). Alert on
`omwmp_backup_age_seconds > 7200` (already in `deploy/monitoring/alerts.yml`: BackupStale).
Set the bucket lifecycle rule to at most 30 days.

## 2. Check the off-box copy and drill a restore (weekly, and before the playtest)
From any machine that can read the bucket, not the game host:

```sh
export LIST_CMD='rclone lsf --format tp offsite:openmw-backups/'
export FETCH_CMD='rclone copyto offsite:openmw-backups/{} {dest}'
deploy/ops/check-offbox-backup.sh --max-age-min 180 --drill
```
It fails if the newest archive is stale, unreadable, or does not boot (`restore-drill.sh --from`).
The drill runs from a checkout (`npm ci` in `server/` once, node 22, curl): it restores the archive
with `tools/restore-sqlite.mjs` (every database integrity-checked) and boots the archive's world
(`worlds/vvardenfell` on the shared stores at the root, as the gateway does) on the harness entry
`src/testhost.ts`, which needs no game data or sim peer (OT3-657). A boot with the peer and game
data is the peer image's job: docs/PLAYTEST-OPS.md "Backups and restore".

## 3. Restore after a host loss
1. New host, same compose files and `config.toml`. Do not start the stack.
2. Fetch the newest `sqlite-*.tar.gz` and `erasures.jsonl`; untar into `data/`.
3. `node dist/tools/replay-erasures.mjs --data data --log erasures.jsonl` (re-erases anyone
   erased after that archive).
4. Start the stack; run `restore-drill.sh`-style checks (log in, load a character).
Loss is bounded by the backup interval (one hour) plus the write-behind flush.
The archive carries `admin-totp.json` (the `/admin` second factors, OT3-638), so the owners sign
in with their authenticator as before. Lost authenticator or a damaged file: docs/PLAYTEST-OPS.md
"`/admin` two-factor" (`--admin-totp-reset`, or delete the file; both need a shell on the box).

## 4. External uptime
`PROBE_PATHS="/ /worlds" WORLD=vvardenfell deploy/ops/uptime-probe.sh https://<host>` from cron
on a different machine, with `ALERT_WEBHOOK` set. It alerts after 3 failed probes and again on
recovery. `WORLD` also fails the probe when `/worlds/<id>` says the world is down or has no sim
peer (`recovering`). Behind the public Caddy, keep `PROBE_PATHS` set: the default `/healthz` is
not proxied there (it is for a probe that reaches the gateway directly). Keep the
in-box Prometheus alerts (they cover degradation; this covers the box being gone).

## 5. Core pinning (host change, apply by hand)
The shared cores are the limit, not RAM. In the compose override, give the sim peers their own
cores, e.g. `cpuset: "2-5"` on the peer service and `cpuset: "0-1"` on the gateway, and leave
the rest to co-tenants. Verify with `docker inspect --format '{{.HostConfig.CpusetCpus}}'`.
