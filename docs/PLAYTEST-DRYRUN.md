# Playtest dry run: two fresh accounts, before anyone is invited (OT3-427)

Two people, **A** and **B**, on two different internet connections, each with a sign-in account
that has never touched this server. One operator reads the server. About 100 minutes. Do it on
the test server, on the images and the data dir the playtest will use. Scenarios skip sign-in,
the file upload, the handle and character creation, so this run is the only check of those.

Placeholders: `<PUBLIC_HOST>`, `<HOST>` (ssh alias), `<ENGINE_TAG>`, `<PEER_TAG>`, `<PEER>` (the
gateway+peer container), `<ENGINE_DIR>`, `<PEER_DIR>`, `<DATA_DIR>`, `<DATA_FILES>` (your own
retail Data Files), `<METRICS_TOKEN>`.

**Marks.** **N** = the author did not run this command (it needs docker, the host or a live
server). **T** = the tool behind it is run by a test in `server/test/`. Every log event and
metric name below was taken from the server source. No step of this sheet has been played yet:
what the player should see is the intended behaviour, and the wording on screen was not checked
against a running page.

**Reading the server.**
- Log, by event: dashboard `GET /admin/api/logs?since=<ISO time>&text=<name or account>&filter=<event prefix>`
  (PLAYTEST-OPS.md row 10), or on the host `docker logs <PEER> 2>&1 | grep '"event":"<event>"'`. **N**
- Metrics: `curl -s -H 'Authorization: Bearer <METRICS_TOKEN>' https://<PUBLIC_HOST>/metrics`,
  or `GET /admin/api/metrics` from the dashboard. **N** Save one scrape before step 1 and one
  after step 15; "unchanged" below means the same value in both.
- Who is where: `/list` on the dashboard Console page.

## First boot on real data

Each line can stop the server or shut every player out. Do them in this order.

| # | Check | Command | Pass | What a failure does |
|---|---|---|---|---|
| P1 | Phase tables and their stamp | Tables in the image: `MWDATA_DIR=<DATA_FILES> deploy/build-prod.sh` builds both images and checks them (`--dry-run` prints the commands). **N** Tables on the host (`PHASE_TABLES=host`): `server/tools/build-tables.sh <DATA_FILES> <OUT_DIR>`, mount `<OUT_DIR>` and set `OMW_PHASE_TABLES`. **N** | build-prod.sh ends without `FAIL`. At boot: one `content_table.stamp` line, then `content_table.phase_refs`, `content_table.ref_positions` and `content_table.loaded`. None of `content_table.stamp_mismatch`, `content_table.unstamped`, `content_table.bad_stamp`, `content_table.phase_tables_missing`, `content_table.phase_tables_incomplete`. | The server starts. With a stamp mismatch and `[phases] requireMatchingTables` (default on) every player is disconnected with `SHUTDOWN` and a "closed for maintenance" message. Fix: rebuild the tables for the content list in use, restart. deploy-compose.sh also refuses to ship a peer image without usable tables. |
| P2 | Config | `docker run --rm -i --entrypoint node <PEER_TAG> dist/tools/check-config.mjs - --profile playtest < config.toml` **N** (checker **T**: `playtest-profile.test.ts`). From a checkout: `cd server && npx tsx tools/check-config.ts <config.toml> --profile playtest` **N** | Exit 0, last line `0 error(s), …`. Read every WARN and accept it on purpose. At boot: `config.profile_check` with `"profile":"playtest"` and `"errors":[]`. The peer container needs `OMW_CONFIG_PROFILE=playtest`, or that line judges the production profile. | Exit 2: the loader refuses the file and the server would not boot. Exit 1: an ERROR; the server boots anyway (the boot line only reports), deploy-compose.sh with `--config-path` refuses. |
| P3 | Engine pin | `docker run --rm --entrypoint cat <ENGINE_TAG> /srv/engine-version.txt` **N** | The 12 hex characters equal `OMW_ENGINE_PIN` in the peer compose env (or `[engine] pin`). P2 prints an `OK` line for `[engine] pin: pinned to <hash>`. | With `[engine] enforce = "refuse"` and a wrong pin every tester is disconnected with `BAD_ENGINE` (`omwmp_disconnects_total{code="BAD_ENGINE"}`). With `"warn"`: `engine.hash_mismatch` lines only. |
| P4 | Backup before the new image opens the data | deploy-compose.sh does it in step 5/8 (after the pre-swap smoke, OT3-117) (`<PEER_DIR>/backups/sqlite-<stamp>/` and `data-<stamp>.tar.gz`). By hand: the hourly line in PLAYTEST-OPS.md "Backups and restore". **N** | `backup ok: <n> dbs -> …`. | No backup, no way back from P5 or P6. Do not start. |
| P5 | SQLite check | Automatic when each database is opened. | No `sqlite.corrupt` line. | The process logs `sqlite.corrupt` and exits with "… failed PRAGMA quick_check … Refusing to start". Restore the last good archive (PLAYTEST-OPS.md "Restore"). Never set `OMW_SQLITE_CHECK=off` on a server with players. |
| P6 | Migration 005 (facts rows) | Automatic, once per `players.db`. | One `sqlite.migrated` line with `"migration":"005-player-facts"`. If characters with facts existed: one `players.migration_backup` line naming `players.db.pre-005-<time>`; keep that file until the playtest is over. | A failed migration is rolled back and the server does not start (`migration "005-player-facts" failed on …`). The old build still runs on that data: roll the images back (below). |
| P7 | Deploy | `deploy/deploy-compose.sh --dry-run --host <HOST> --engine-dir <ENGINE_DIR> --peer-dir <PEER_DIR> --engine-tag <ENGINE_TAG> --peer-tag <PEER_TAG> --url https://<PUBLIC_HOST> --public-host <PUBLIC_HOST> --config-path <DATA_DIR>/config.toml --config-profile playtest`, read the output, then the same line without `--dry-run`. **N** | Ends `deployed <ENGINE_TAG> + <PEER_TAG> to <HOST> (backup …)`. | A failed health check or gate retags `:prev` and starts the old containers. Data is not rolled back. |
| P8 | World is up | Log and one metrics scrape. **N** | `server.start`, `content.authoritative` (the file list you expect, in order), `simpeer.ready`, `sim.state` with `"to":"up"`. `omwmp_world_simulated 1`, `omwmp_simpeer_disabled 0`, `omwmp_simpeer_crashed_total 0`. | No peer: players stand in a world with no NPCs and joins are refused after 120 s. See PLAYTEST-OPS.md row 8. |

## The run

Do the steps in order. Stop the clock at the time box; an overrun is a finding. After each step
the operator checks the log and, where named, the metric.

| # | Step | Box | The player should see | Check on the server |
|---|---|---|---|---|
| 1 | **Sign in and pick a handle.** A, then B, each on their own connection. | 8 min | The provider's page, then back on the play page signed in. A handle is asked for once and accepted. | `auth.sso_ok` once per account with `"created":true`; the two `ip` values differ (if they are equal, `[limits] trustedProxies` is wrong: stop). `frontdoor.profile_set` (or `player.profile_set`) with the handle. `omwmp_auth_total{op="sso",result="success"}` +2, `omwmp_accounts_created_total` +2, `omwmp_signup_refused_total` unchanged. No `auth.sso_failed`. |
| 2 | **Upload game files.** Each picks their own Data Files folder in the wizard. | 12 min | Each needed file is ticked off; the wizard finishes without a red note. | `locker.esm_verified` per master file and account, then `locker.attested`. None of `locker.refused_esm`, `locker.rejected_esm_content`. Later, at join: no `content.edition_mismatch`. |
| 3 | **Create a character.** Both go through the whole creation, name included. | 15 min | The game loads. Creation runs to the end. Neither sees the other, nor other players, during creation. | `frontdoor.character_provisional`, `player.sso_login`, `conn.auth_char` with `sent` equal to `resolved`, `conn.chargen_state` with `"inChargen":true`, `player.join_world`. At the end of creation: `character.created` with the account and `charId`. `omwmp_join_latency_seconds_count` +2. `omwmp_disconnects_total{code="BAD_ENGINE"}`, `{code="BAD_CONTENT"}` and `omwmp_test_builds_refused_total` unchanged. No `state.character_name_refused`, no `character.adopt_full`. |
| 4 | **Meet.** Both walk out and stand together outdoors. | 5 min | Each sees the other's body and name, and sees them move smoothly. | `/list` shows both in the same cell. `player.cell_change` for both ids with the same `cellKey`. `omwmp_sessions_in_world 2`. `omwmp_moves_refused_total` and `omwmp_cell_change_refused_total` unchanged. |
| 5 | **Friend and party.** A adds B as a friend; B accepts. A invites B to a party; B accepts. | 5 min | Both see the other in the friend list and in the party list. | `social.friend_added` with both accounts. A party writes no log line: `/list` shows `party: …` on both rows. No `social.spam_refused`. |
| 6 | **Chat and whisper.** One line each in say, World and Party; A whispers B. | 4 min | Each line arrives once, under the right label (`[World]`, `[Party]`, `[Whisper]`). The whisper reaches only B. | `chat.say`, `chat.world`, `chat.party` with `from`; `chat.whisper` with `from` and `to`. No `chat.rate_limited`, `chat.global_refused` (probation is 0) or `chat.filtered`. |
| 7 | **Trade.** A gives B one item for some gold; both confirm. | 5 min | The item and the gold change hands once. Nothing is duplicated or lost. | `trade.done` with `a`, `b`, `aGave`, `bGave` as traded. No `trade.short`, `contain.trade_refused`, `item.unexplained_increase`. `/inventory <player>` for both matches what they hold. |
| 8 | **Talk to an NPC.** A opens dialogue with a town NPC and asks one topic; B watches, then talks to the same NPC after A closes. | 5 min | The NPC stops and faces A for the talk, and walks on afterwards. B gets the dialogue once A is done. | `quests.dialogue_hold` with `"hold":true` at the start and `"hold":false` at the end, each naming the NPC `ref` and the `cellKey`. No `quests.dialogue_not_parked`, no `quests.dialogue_idle_released` while A was still talking. |
| 9 | **Fight outdoors.** Still partied, both attack one hostile creature near the town until it dies. Both loot. | 10 min | Hits land, the health bar drops for both, the creature dies once and stays dead. Each finds loot. | `world.kill` with the creature's `refId` and `by` = the killer's name (not `unattributed`). `omwmp_combat_dropped_total` unchanged. If a `phase.fork` line appeared, a `phase.fork_end` follows and `/list` shows no `fork <id>` afterwards. |
| 10 | **Fight indoors.** Both enter a cave or tomb through its door and kill one hostile inside. | 10 min | The interior loads for both, they see each other inside, the fight works as in step 9. | `player.cell_change` for both with the interior's `cellKey`. `world.kill` with `by` = a player name. `omwmp_world_simulated 1`, `omwmp_combat_dropped_total` and `omwmp_cell_load_refused_total` unchanged, no `conn.cell_load_flood`. This is OT3-300: it has no passing run yet. |
| 11 | **Die and respawn.** B lets a creature kill them. A watches. | 6 min | B falls, gets the death screen, comes back at the respawn point alive. A sees B fall and vanish, not a standing corpse. No revive prompt (downed is off). | `player.death` with B's name, then `respawn.sent` with B's id, a `cellKey` and `via`. No `downed.down`, no `state.death_unconfirmed`, no `respawn.no_destination`. |
| 12 | **Rest.** A rests 8 hours while B stands next to them. | 4 min | A's rest completes and A's health is back. B's sky and clock do not jump. | `time.personal` with `from` = A, `"hours":8`. No `time.skip_refused`, no `time.request_dropped`. |
| 13 | **Travel.** A pays a travel service to another town. B stays. Then B follows the same way. | 8 min | A arrives in the other town. B sees A leave, then finds A there. The party is still listed for both. | `player.cell_change` for A, later for B, with the destination `cellKey`. `omwmp_far_travel_refused_total` and `omwmp_cell_change_refused_total` unchanged. No `conn.far_travel_flood`, `conn.cell_change_refused`, `conn.move_refused`. |
| 14 | **Log out and back in.** Both close the tab, wait one minute, sign in again and pick the same character. | 8 min | Each is where they stood, with the same items, gold, journal and friend. No second file upload is asked for. | `player.leave_world` for both. Then `player.sso_login`, `conn.auth_char` with `resolved` = the same character id as in step 3, `conn.chargen_state` with `"inChargen":false`, `player.join_world`. `omwmp_persist_flush_failed_total 0`, `omwmp_resume_no_pose_total` unchanged. |
| 15 | **Second character.** A creates a second character, finishes creation, leaves, then enters the first again. | 12 min | The second character starts creation from the beginning with nothing from the first. The first is unchanged afterwards. | `frontdoor.character_provisional` with a new `id`; `conn.auth_char` with `sent` = `resolved` = that id and `conn.chargen_state` `"inChargen":true`; `character.created`. Back on the first: `conn.auth_char` `resolved` = the first id. `/inventory` and `/quest` of the first character are as after step 14. |

**After step 15.** Take the second metrics scrape and compare against the table in
PLAYTEST-OPS.md "Metrics to save at the end". For this run also: `omwmp_server_crashes_total 0`,
`omwmp_simpeer_crashed_total 0`, `omwmp_client_errors_total` (each count is an error line a
browser posted: read them in the log), `omwmp_wire_checks_total{result="observed"}` (a count
here is an honest action a check would have refused under enforce: note the `check` label).
Then take a backup by hand (P4) and keep both scrapes and the log window with the notes.

## Stop and rollback

**Abort: do not invite testers, or end the session if they are already in.**

| Failure | Why it aborts |
|---|---|
| Any of P1 to P8 does not pass | The server is down or shuts players out. |
| Step 1, 2 or 3 fails for either account, or the two `ip` values in step 1 are equal | Nobody new can get in, or every tester shares one address and its limits. |
| `sqlite.corrupt`, `players.flush_failed`, or `omwmp_persist_flush_failed_total` above 0 | Characters are not being saved. |
| Step 14: a character comes back without its position, items or journal | The same, seen from the player's side. |
| `server.crash`, `simpeer.crash_loop` or `simpeer.disabled`; or `omwmp_world_simulated 0` for more than 120 s | No simulation; joins are refused. |
| Step 4 or 9 fails (players cannot see each other, or an outdoor fight does nothing) | The session has no content. |

**The maintainer decides, with the finding written down:** step 10 (indoor fights, OT3-300) and
step 15. A playtest limited to outdoors, or to one character each, is possible if testers are
told beforehand.

**Carry on and file a ticket:** a failure only in steps 5, 6, 7, 8, 11, 12 or 13, when the
staff command for it on the incident card works (`/send`, `/respawn`, `/restoreitem`).

**What the operator runs to abort**, in this order:

1. Close the door: `POST /admin/api/maintenance {"on":true,"message":"<text>"}` (owner). It
   disconnects everyone and refuses joins. With testers online, broadcast first (PLAYTEST-OPS.md
   row 9). **N**
2. Save the evidence: `GET /admin/api/export`, one metrics scrape, the log window. **N**
3. Roll the images back, if the cause is the new build. On `<HOST>`, what deploy-compose.sh
   runs in its own rollback:
   `docker tag <ENGINE_IMAGE>:prev <ENGINE_TAG> && docker tag <PEER_IMAGE>:prev <PEER_TAG>`,
   then `docker compose up -d` in `<ENGINE_DIR>` and in `<PEER_DIR>`. **N** The `:prev` tags
   exist only after a deploy over a running server; a first deploy has nothing to go back to.
4. Roll the data back only if the new build changed it (migration 005 ran, or characters were
   written that must go): PLAYTEST-OPS.md "Restore" with the archive from P4. An older build
   does not read the fact rows migration 005 made, so images back means data back too: the P4
   archive, or the `players.db.pre-005-<time>` file as its `players.migration_backup` line says. The owner decides; everything since the archive is lost. **N**
5. Turn maintenance off (`{"on":false}`) only after P8 passes again and steps 1, 3 and 14 were
   repeated with one account. **N**

## Dry run of the data upgrade on a copy of the test server's data (OT3-305, 2026-11-13)

Run by the author on the laptop, never on the server. Copy: `ssh <HOST> 'sudo tar -C <DATA_DIR> -cz --exclude=logs --exclude=locker-blobs --exclude=gamedata .'`
streamed to a scratch dir (the -wal/-shm files ride along, so SQLite recovers them). Nothing on the server was written.
Tables built from retail Morrowind, Tribunal, Bloodmoon with `server/tools/build-tables.sh` (4 s). Order, as the runbook says: tools on the old data first, then the first boot of the new build.

| Step | Result |
|---|---|
| Data found | The test server (players.db at migration 004) held 0 characters, 0 snapshots, 2 accounts, 21 shared cell docs, empty records.db. |
| `repair-fact-keys` dry run, then `--apply --backup-dir` | 0 characters, 0 facts: rewrite 0, duplicate 0, conflict 0, ambiguous 0, unresolved 0. 0.3 s. |
| `migrate-quest-facts` dry run, then `--apply --backup-dir` (backup, integrity check and restore drill passed) | 200 refs already at the content default, 38 changes in the shared docs, all `unattributable-keep` (script start-up disables such as `bmstartupscript`; no character to attribute to; left shared). Applied: 0 facts, 0 shared changes restored. 0.2 s. |
| First boot of the head build on the tool-applied copy | Migrations applied: players.db 005-player-facts, world.db 003-intents, moderation.db 003-quarantine, admin_audit.db 002-admin-audit-outcome. No `players.migration_backup` line (no characters). Boot 0.4 s. `content_table.stamp` and `phase_rekeyed` lines present; no stamp warnings. |
| Row counts before -> after | Every existing table unchanged. New empty tables: player_facts, player_rev, intent, quarantine, party_lfg. The probe login added accounts 2 -> 3 and logins 0 -> 1. |
| Boots and admits a character | Yes: a fresh account registered (SSO switched off on the local copy only) and got `SessionWelcome`. |
| Same boot with no tools run first | Same migrations, 0.6 s. |

What this does NOT prove: the test server has no character data yet, so attribution of facts, key repair and `players.facts_split` on real documents are covered only by the synthetic rehearsal (`server/test/upgraderehearsal.test.ts`). Repeat this section when characters exist (one row per step above) before the first prod upgrade. No tool bug showed up on this data.

## Commands on this page that were not run by the author

All of them: `deploy/build-prod.sh`, `server/tools/build-tables.sh`, both `check-config` lines,
the `docker run … cat /srv/engine-version.txt` line, `deploy/deploy-compose.sh` (with and
without `--dry-run`), the `docker logs` grep, the `curl …/metrics` line, every `/admin/api/…`
route, the staff console commands, and the `docker tag` / `docker compose up -d` rollback lines.
