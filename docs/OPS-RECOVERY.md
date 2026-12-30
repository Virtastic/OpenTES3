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
The files are written a moment after the event, off the game's thread (OT3-3495). A crash, a SIGTERM and every ordinary exit write
the rest first; a process killed outright (SIGKILL, out of memory) can lose the last lines there, and so can one that hung and was then killed: look in the journal for those.
`log.lines_dropped` in a file means that the disk did not take the lines for a long time, and how many are missing at that place.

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

## 9. Going back from the January release to the images of 2026-12-25 (OT3-1063)
Read from the code of both sides (b8f2b18bd, and the later a07c179a3, b38bcd370, cfd53d9ef and 1c8c5a894, against c67dfdd5e; then what is stored, up to bc1efedf8,
against 40fbfa0f6: 2590, 2591, 2623 and 2626 bring no new field), **not rehearsed and not played**.
A January build with other commits in `server/src` needs this section read again. Rehearse it on a copy of the live data before the January deploy, and
correct this section by what that shows.

**In short:** no table and no column of a database is new, and no record was found that keeps the older server from starting or that it cannot read. A
field it does not know it leaves in the record and writes back. Only a word in the config can stop it (below).

**Until it is certain that January stays,** leave these two switches at their defaults:
- `[rules] offlineDays = "world"`. With `"own"`, all days a character was away pass at one login on the older images: contracts, rented rooms,
  Corprus. No switch puts that right afterwards (finding 748).
- `[rules] homeThingsApart = false`. With it on, the older images show everybody everything laid down in a home, and a room with 2,000 things or
  more takes no new ones. Nothing is deleted (finding 2363).

**The Topics tab of the journal:** January keeps 10,000 answers of a character, the older images cut that to 2,000 again at the next new answer (finding
2674). The older answers are then gone for good; nothing else hangs on them.

**A word in `[fx] off` that only January knows stops the older server:** it does not start. New since Christmas:
`agediron`, `ashnight`, `ashstream`, `bodyslope`, `bodysplash`, `calmflash`, `calmleaves`, `cityfog`, `cleanhair`, `cloudshade`, `dryroof`,
`dullrock`, `dynres`, `evenlight`, `eventrail`, `fallfoam`, `fallripple`, `fallspeed`, `farbeasts`, `farflame`, `farfriends`, `farleave`, `farpose`,
`farrain`, `flamebreath`, `flameglow`, `fulldust`, `grainfar`, `grit`, `groundpass`, `killstep`, `legturn`, `lownight`, `lowsky`, `meshflat`,
`meshround`, `moonsoft`, `onename`, `ownshadow`, `plumewind`, `rainlamps`, `refrdist`, `ripplebody`, `roomcolour`, `shadeshape`, `sharpland`,
`shelter`, `skycurve`, `smallfar`, `smoothmap`, `snoweye`, `snowsoft`, `snugshadow`, `softdark`, `softrim`, `splash`, `starlite`, `steamfade`,
`stormfog`, `stormsight`, `swapease`, `treeshade`, `wakefoam`, `watercull`, `waterhue`, `weaponclose`, `wetshade`, `whitewater`, `windowlight`,
`worldedge`.
`deploy-compose.sh --rollback` puts the whole config of before the deploy back (`config.toml.pre-<stamp>`), so there it does no harm, **unless
the word was in the file before the January deploy already: do not write one in earlier.** Going back by hand, or by a deploy of the older images: take the word out first. (`[fx] on` and
the other new keys are not read by the older server.)

**At the rollback:**
0. **Before all of it, if the maintainer wants it:** `node tools/before-rollback.mjs --data <data dir>` counts the companions' packs the older
   images would throw away (`was`, below). It only reads, so it may run while January does. Is it 0, there is nothing to do. Else stop the game
   cleanly, run it with `--apply --backup-dir <dir>`, and only then go back: each pack is put where the older images keep it, and its companion
   carries it when he follows that player again. With January's own image, before the older one has started once. It copies
   `players.db` first (`players.db.before-rollback-<time>`), changes nothing else, and a second run does nothing (OT3-3653).
   Nothing runs it by itself: not `--rollback`, and not a deploy that goes back on its own.
1. Stop the server cleanly. After a kill, what was on its way in that moment can go wrong on the older images: a thing that should come back to its
   place is lost, a gold count is wrong until the page tells its next pack, an open pickup counts as missing (findings 1500 and 2586).
   An empty room record with an empty name can come into `world.db`; no reader was found that stumbles over it. And the gold in a record can stand below
   0 (OT3-2586: the price of a purchase no pack had shown yet, where the record held less than that; at most that price). By reading, the player gets
   in, has 0 gold and loses nothing else, and the first change in their pack puts the record right; until then the simulator goes over their body in
   every frame, does not wear their gear down, and passes on no disease caught there. It also writes a line `sheds 0 x gold_001` to its log
   in each of those frames: the sign to look for. Only a debt of more than 20,000 is noted as an implausible gain,
   if gold is that first change: not the player's fault. Look for both in the rehearsal.
2. A copy of `players.db` is made before the older images start: `<backup dir>/players-before-rollback-<stamp>.db`. `deploy-compose.sh` does it in both
   cases, with `--rollback` and when a deploy's own check fails and it goes back by itself. There is none when the January server had not been started yet
   (then it wrote nothing), or when the script says `WARN no copy of the players' records`; the rollback goes on all the same. By hand:
   `node tools/after-rollback.mjs --copy --data <data dir> --out <file outside the data dir>` (commands: `docs/RELEASE-2026-12-25.md` 5.6). For
   January the tool only makes the copy. It gives none of the things below back.
3. The engine pin goes back with the images. **Do not restore the pre-deploy backup** for any of this, as in section 8.

**What the older images misread or lose:**

| what January wrote | on the older images | when January is back |
|---|---|---|
| Somebody who follows a player to a place (finding 1064, `followTo`) | Follows and does not arrive, as before January. The end is dropped when the walk is written again | Does not arrive either, if it was dropped. The player needs the line again; not checked for every line |
| The same order, told by a page of January in the last seconds and not yet taken by the server (it stays in the browser's storage) | The older page tells it once more, and the older server takes it for an escort: the NPC walks ahead of the player, for a room towards a meaningless spot | As they stand then. The player needs the line again |
| A friend's thing on a dead companion (2558, `laid`, `laidWith`) | Lies on two bodies, and both can take it | What was taken twice stays. Only bodies that lie there at that moment |
| A companion's pack kept under a friend's body (2559, `was`) | Out of reach, and gone for good as soon as the friend leaves the body, or any companion's pack of theirs is written | Back, if neither happened. Else only from the copy of step 2, by hand. **`server/tools/before-rollback.mjs` prevents it: step 0** |
| Somebody a script had placed whose death a quest counts, and whom no simulator had named yet (2528, `spawnAsks`) | A hunter never comes, and the hunt waits for good, as before January. One who has a kill stage as well is owed in the older record too, and comes | The hunter is asked for when the player is back at the place, also when the hunt has ended in another way meanwhile. One with a kill stage as well can come a second time, also when he was killed meanwhile; whether the games have such a one was not looked up. A plain kill target does not come twice |
| Quest steps that wait for a friend whose page is loading (2529, `waiting-steps.json` in the world's data dir) | Never read: the friend does not get the step | Read and deleted at the first start; older than 30 minutes it counts for nothing |
| A death only the simulator had seen (2600, `untold` in `deathWait`) | The character waits out the rest of the minute and stands up. What else a death does (the line in the chat and the rest) does not happen | Nothing to do: the wait is over |
| Whom somebody talked to last (2530, `lastTalk`) | Ignored: after a crash "travel together" can be refused, as before January | Counts in the first minute after the login, if January is back within six hours. Later it does not |
| Whose place is kept after a restart (2780, `exited` in a character's record, `inside-before.json` in the world's data dir) | Neither is read: places are kept for two minutes, as before January, and in a full world whoever comes later waits in line | Whoever had signed out before the rollback and plays on the older images has no place kept if those crash and January starts next; their next login puts it right. The file is read and deleted at the first start, and counts for nothing after fifteen minutes |

`followTo` holds for a January build with 5fb8ce0ca in it. Without that commit the first row is worse: the NPC walks ahead of the player, and for a
room towards a meaningless spot outdoors.

**An old fault is back, nothing is lost, nothing to do:**
- Whoever loses Falura Llervu, Nartise Arobar or Frelene Acques on the way (2696) stays without her, unless her two hours ran already: those end there too. Once January is back, she rises two game hours later. Should she have
  stood up and been struck down by the player's own hand on the older images, she rises all the same, once.
- The same for Falco Galenus, Unel Lloran and Aldam Berendus of Raven Rock (2695). Falco's stage goes back (`CO_12` 200 to 100) only where January runs: if his two hours end on the older images he stands there with nothing to say, and once January is back the stage follows within a minute.
- A reload in the seconds after a werewolf's death can make them a known werewolf again. Once January is back, one later wolf night can end early (2501).
- An opponent of a quest whom the login repair had set on the player again can stand calm (2545).
- After a party has parted, a friend can meet or count an enemy placed for the leader (OT3-3423, `tag`).
- What a script did on a page that died just before the rollback is lost (2543): the older page does not take it out of the browser's storage.
- Whoever stands in the Arena Pit for a quest's fight as the server changes is anybody's target there again (2585).

**An old fault is back, and it can shut a way:** a switch of the Ghostgate can stop working for everybody (2626, OT3-3555), as on the images of
2026-12-25 before January, and what was saved before January counts again too. The sign: the switch of a gate does nothing, for nobody, and another restart does not help. With January back it works again.
What can be done about it before January is back stands on the ticket OT3-3555 (untried; the maintainer decides).

**Two things the older images do harm to** (by reading, not tried):
- **A room where more than 500 dropped things lie** (January allows 1,200, finding 2676): at the next drop there the older server takes away as many as
  it takes to be under 500, the cheapest first, for good. Never in a stronghold. Before going back, count them in the copy; there is most likely no such room in the first days.
- **A letter that still waits for its sender's goods** (OT3-3804; two minutes at most): the older server hands it out at once, so what is in it can be there twice.
  Only where `[mail]` is on; it is off live. With letters on: switch them off, wait three minutes, then go back.

**Ignored without harm, kept, and right again with January:** `given` with slaves in it (709), `undoneTakes` (1559: judged by the pack of that later day),
`fought` (OT3-3268: six hours), `id` of a companion's pack, `k` of a placed person, `homes` and `homesBy` (2363: what was taken meanwhile is
struck off), `handing` (2514: what was handed over in the last second), `soldLeft` (2622: what was sold to a trader who died; it waits), `inside` and `before` of the town point (2804, 2805: the dead stand up where they did before). In the browser: up to 48 MB of generated relief (`genmaps-v1`), which the older page neither reads nor clears; and Sneak, which January
moved from Ctrl to C in the stored keys (OT3-2804), stays on C.

**The quality a player picked in Options** (Detail Level, OT3-1258: `opentes3.quality` in the browser's storage) and the page's own verdict on a slow
card (OT3-1134: `opentes3.cardtier`, off by default, a month at most) are not read by the older page: it starts on the quality it finds for the machine.
Somebody who had picked Low can have a heavier picture again; `?tier=low` in the address gives them Low, for as long as it stands there. With January the choice counts again (after a
killed run on a quality above the machine's own, January can start on Auto once, or drop the choice).
The choice itself leaves nothing in the engine's stored settings: what belongs to a quality is written anew at every start, into a file that is not kept.
Two values can stay from an online start on a picked quality, both by code the older page has too, and both stay with January as well:
- `actors processing range`, if the player had moved that slider: on Medium and High a lower value is raised to 7168, and on Low it then stays 7168.
- The list of effects, if the player changed it in the effects window: the whole list of that start is kept.

Options puts either right; `?resetcfg=1` puts all stored settings back (the older page's leaves `opentes3.quality` alone). The other way round, a stored
viewing distance above that start's quality is taken out when the last run was killed, as on the older page.

**The same form as before, so it stays good:** what a credited step laid into a friend's chest (2589), where a companion stopped at the end of a walk (1463),
`walkOrders`, and what the login repairs changed (2464, 2540, 2545, 2547): ordinary quest values, which the older images play on.
`[persist] stuckJournal = "report"` and `lostWalks = "report"` write nothing. Quests that `"apply"` has set back are ordinary earlier steps.
`[persist] unreadDeaths` likewise: a row that `"apply"` has opened again is one the older images play, once.

**Somebody asks for their account to be erased while the older images run:** those do not know `fought`, `homes` and `homesBy`, so the character's
number stays in them until January runs and that room is loaded. If January does not come back, delete `waiting-steps.json` and `inside-before.json` by hand: they say who was there.
