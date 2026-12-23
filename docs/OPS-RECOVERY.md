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
   Then `chown -R 1001:1001 data`: the archive's files belong to root, and the server (user 1001) cannot open a database of root's (finding 1815).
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

## 6. NPCs pushed out of their rooms (OT3-876, after OT3-874)
Before 757a1bc9 the sim peer held every occupied interior in one collision world, so another
held room's geometry could push an NPC through its own floor. The cell's saved actor snapshot
(`world.db`, table `cells`, `doc.actorOverrides.actors`: one `{ref|net, x, y, z, rotZ, hp, ...}`
per actor, written when the cell goes dormant) keeps that position, and the peer puts the NPC
back there on the next visit. `server/tools/displaced-npcs.mjs` finds them:

    node server/tools/displaced-npcs.mjs <copy of the data dir | world.db> --data-files <dir with the ESMs>

It reads the retail placements from the ESMs (the world's content list, `world_global` `content`)
and lists every interior snapshot entry more than `--threshold` (200) units below its ESM placement
or outside the cell's ref bounds grown by `--margin` (512): JSON on stdout, a summary on stderr.
The default is a read-only dry run. `--apply` (optionally `--refs c:<index>:<file>,<cellKey>,...`)
writes `<world.db>.pre-displaced-<time>` first, then sets each flagged content ref placed in that
cell back to its ESM x/y/z, keeping health, disposition, AI and death. Entries with no placement
in the cell (net actors, NPCs a quest moved there) are listed as `manual` and never changed.
Read the list before applying: an NPC that legitimately walked downstairs can show as `below`.
`--apply` needs the server stopped (a running world keeps the last snapshot in memory and writes
it back); it refuses a `world.db` whose `-wal` is not empty. Undo: stop the server, put the
`.pre-displaced-*` file back as `world.db`.

The refKeys are the engine's numbering, which counts every content file, `.omwscripts` included
(on retail `builtin.omwscripts` is 0, so Morrowind.esm refs are `c:<index>:1`). The tool takes the
list from the world itself (`world_global` `content`); a `world.db` that stores none is only
guessed at in a dry run (`contentSource: "guessed"`), and `--apply` refuses it unless
`--content-list` names the list (openmw.cfg `content=` lines or one name per line, `.omwscripts`
kept in place).

**Production needs the maintainer's explicit go-ahead,** for the dry run on a copy and again for
any `--apply`. Run the dry run on a copy, never on the live data dir, and apply only during a stop
the maintainer has approved. Two ways:

- **With the next deploy (recommended).** `deploy/deploy-compose.sh` step 5b runs the tool from the
  peer image being shipped, while both projects are stopped and after the step-5 backup:
  - `--displaced-npcs report`: a dry run on a COPY of the world databases extracted from step 5's
    `data-<stamp>.tar.gz` (the live data dir is mounted read-only, for the game data only). The
    summary is in the deploy log; the JSON is kept as `<backups>/displaced-npcs-<stamp>.json`
    (mode 600). Nothing changes.
  - `--displaced-npcs apply --displaced-refs <refKeys>|all`: the same report, then `--apply` on
    the stopped data dir for the approved refKeys only (`all` = every `restore` entry of the
    report). There is no default list: name what the maintainer approved from an earlier report,
    or `all` when the maintainer approved applying the report unseen. The pre-apply copy goes to
    `<backups>/displaced-<stamp>-pre/<world>-world.db.pre-displaced-<time>`, the result to
    `displaced-npcs-<stamp>-applied.json`.
  - Either one failing (a `-wal` left by an unclean stop, no content list, a tool error) is a WARN:
    the deploy goes on with the data as it was. `--dry-run` prints the step and runs nothing.
  - Typical sequence: deploy N with `report`; the maintainer reads the JSON (or the log's list)
    and approves refKeys; deploy N+1 (or a maintainer-approved stop) with `apply`.
- **Off the box.** Fetch an off-box archive (section 2), untar it into a scratch dir on the laptop
  and run `node server/tools/displaced-npcs.mjs <scratch> --data-files play/mwdata` there. Any
  `--apply` still happens on the box, during an approved stop (the deploy's step 5b, or by hand:
  stop the peer project, `docker run --rm --network none --user 1001:1001 --volumes-from
  <stopped peer> -v <backups>:/backups --entrypoint node opentes3-mp:prod
  tools/displaced-npcs.mjs /data --data-files /data/gamedata --apply --backup-dir /backups/displaced-<date>
  --refs <refKeys>`, start it again).

A `--refs` cellKey that contains a comma (most do: "Balmora, Guild of Fighters") cannot be listed,
because the list is comma-separated: give that cell's refKeys instead.

## 7. Where the logs are after a deploy (OT3-1487)
A container recreated by a deploy loses nothing a player report needs. Three places, all on the host:

| What | Where (play.opentes3.com layout) | Covers |
|---|---|---|
| The world: `player.join_world`, `conn.close`, `world.*`, `simpeer.*`, `actor.*`, `econ.*`, `quests.*` | `/opt/opentes3-mp/data/worlds/vvardenfell/logs/server.log` and `.1`-`.5` (8 MB each; each world process logs to its own `--data` dir, `server/src/main.ts`) | about two weeks at the 2026-12 rate, across deploys |
| The gateway: front door, `/auth`, `client.log`, `world.started`/exits | `/opt/opentes3-mp/data/logs/server.log` and `.1`-`.5` | about one day (`client.log` is chatty) |
| Both, as the container's stdout | journald, tag `opentes3-mp` / `opentes3` (compose `logging: journald`) | as long as the shared journal keeps it (by size) |

Read them read-only, for example:
`ssh ovh-vps 'sudo -n cat /opt/opentes3-mp/data/worlds/vvardenfell/logs/server.log* | grep "<character key>"'`, or
`ssh ovh-vps 'sudo -n journalctl -t opentes3-mp --since "2026-12-03 10:00" --until "2026-12-03 11:00" -o cat'`.
The dashboard's log view and a ticket's log slice (`logWindow`) read the world's files the same way.

## 8. Going back to the old images after the 2026-12-25 release (OT3-2120)
The rollback puts the old images on the data the new ones wrote. Rehearsed against 8093645c
(`server/test/upgraderehearsal.test.ts`, finding 940): everybody gets in with everything the old build knows.

- **Taken from whoever signs in on the old build:** made potions stronger than 100 or longer than 1440 seconds, base attributes and skills above 110,
  the end of a map note over 256 characters, the Strength and Endurance a cured Corprus had left (finding 1921). The body of somebody they killed, once
  it is older than 6 hours and they open it (finding 1840; only bodies a script keeps can be opened then): this one is not given back. An enchanted thing with a charge above 400 only loses its magic until the release runs again.
- **Given back afterwards** by `server/tools/after-rollback.mjs`: `--copy` at the rollback, after the clean stop and before the old images
  start; then, with the release back and stopped, a dry run and `--apply`. Commands, conditions and the undo: `docs/RELEASE-2026-12-25.md` 5.6. On the
  live server only with the maintainer's go-ahead.
- **A werewolf's hunt** (BM_Ceremony2, BM_BearHunt2, BM_BearHunt1): the old build takes away the hunters that were already counted. The same tool has the hunt counted anew (finding 2127).
- **Unseen until the release runs again** (kept in the record, not deleted): items in a companion's pack, an open
  dialogue choice, a waiting escort, a quest target still owed, saved states of scripted items, places marked on the
  world map, what somebody had laid on a body that stood up again (1721). Whoever a quest's script killed is hidden instead of lying there as a body (finding 1490).
- **Somebody who only looked dead to a bystander** (a death lent to them, findings 1180 and 1956) at the moment of the rollback stays dead for that character
  while the old build runs, even after they leave. With the release back he stands up again, as their own quest had left him (run against 8093645c's own code).
- **Do not restore the pre-deploy backup** for any of this: that throws away everything played since the deploy.
- **The engine pin goes back with the images** (`deploy-compose.sh --set-pin` does it, OT3-2126). If players get
  BAD_ENGINE after a rollback, this is why.
