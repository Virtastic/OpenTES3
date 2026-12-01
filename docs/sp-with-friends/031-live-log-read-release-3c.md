# 031: Every recurring line of the release 3c live log, classified (pass 11)

| | |
|---|---|
| Category | live log read (queue item 1 of the standing agent) |
| Severity | n/a: the register; each real defect has its own finding |
| Status | done for `docker logs --since 30h opentes3-mp` read 2026-12-01 ~12:15 UTC (the container started 10:09 UTC; 4633 lines: 984 client.log, 2798 simpeer.output). Copy: ~/opentes3-work/sp1063k/mp.log |
| Ticket | OT3-1063 |

How it was read: client.log texts grouped after normalising times, numbers and ids (131 groups); every warn/error
server event grouped by name; every simpeer.output line with an engine W/E tag or "error/warn" in it grouped.

## Real: findings

| Line | Count | What it is |
|---|---|---|
| `[E] Failed parsing technique 'edgeaa' Line 1 Col 0. unexpected token </>` | every boot | finding 026 (e0a2ba654) |
| `[mp] npc agronian guy ... fell off its spot ... -> put back on its spot` | 1 | finding 027 (5bf6bb279): Tarhiel put back in the sky |
| `[mp] puppet far-gap snap: 199 u off (... dz 199: off its holder's floor)` | 3 | finding 027: a runtime spawn, not traceable from the line; the line now names the record and both z |
| `conn.binary_before_in_world` (type 2: an event) | 6 | finding 028 (83346416c): ClientVisibility sent before Joined and dropped; the hidden state was then never restated |
| `conn.visibility` with gaps across reconnects | 28 | finding 028 |
| `world.merchant_gold_refused goldDelta -1 exceeds_sold` | 1 | finding 030 (6d9126dd7): the refused sale's rounding residue, noted as an anomaly |
| `contain.put_refused` | 26 | finding 023 (message, fixed) and OT3-1102 (the rule, DECISION) |
| `state.appearance_frozen fields "class"` | 3 | finding 024 (78c2aeb7d) |
| every engine `E`/`W` client line logged at info | - | finding 029 (cb7dfc804) |
| `[mp] avatar equip push: ...` (peer) | 471 of 2798 peer lines | fixed, 4d9bba675: every avatar doc re-pushes the same slots (a no-op for setEquipment) about once a second while the owner runs; now said on change only |

## Harmless: documented

| Line | Count | Why it is harmless |
|---|---|---|
| `Warning: OutsideBanner line 38 ... endif without matching if/elseif` | 1 per Bloodmoon boot that loads a banner | Bloodmoon.esm's banner script has a stray trailing endif; OpenMW skips it (same as fallingScript, OT3-1091). Now a known quirk at debug (cb7dfc804) |
| `[E] Failed to load 'meshes/{ashcloud,blightcloud,snow,blizzard}.nif' ... marker_error` | 4 per `?nomw` boot | the Example Suite demo has no weather meshes; a desktop OpenMW says the same. Known quirk (cb7dfc804) |
| `Error: tried to add local script twice for "<id>"` (peer, W) | 15, at cell grants and avatar spawns | `LocalScripts::add` finds the ref already listed, removes the old entry and adds it again; the ref's locals are kept (`Locals::configure` returns at once when initialised). Vanilla OpenMW says the same when a ref is re-added |
| `weather.region_not_here` (ashlands region, in Arrille's) | 1 | a weather claim from the boot's default place, before the restore moved the player; dropped after the pending window, as designed (OT3-582) |
| `[mp] server disconnect: AUTH_FAILED (resume token expired or unknown)` then `(login ticket expired or already used)` then `asking the page for a fresh ticket` | 1 | a session that came back 18 min after its last frame (a sleeping laptop): the parked session was gone, and the page's fresh-ticket reboot is the designed rescue (a new session joined at 12:08) |
| `conn.auth_failed register account already exists` (127.0.0.1) | 3 | the deploy's own gate and smoke |
| `auth.sso_failed unknown_provider nosuchprovider` | 3 | a probe of an unknown provider path; refused as designed |
| `config.profile_check warnings engine.enforce, admin.allow` | 2 | the live config's chosen settings |
| `ExperimentalWarning: SQLite` | 4 | Node 22's node:sqlite |
| `[preflight] door refused: phone` | 1 | phones are refused at the door by design |
| `[sfs] slow read ... NNN ms` | ~60 | streamed game data on a first visit to a cell; performance, not a defect (the cache warms) |
| `[telemetry] ... hidden=1 fps=0.8` | 723 | a background tab's engine barely ticks; expected |
| `[mp] session state: ...`, `[boot]`, `[mw]`, `[assets]`, `[gl] renderer`, `[terrain]`, `[mp] loot: ...`, `Adding data directory`, `Loading content file` | most of the rest | informational |
| `quests.dialogue_hold`, `world.spawn`, `actor.relay_stats`, `econ.pass`, `net.rtt`, `simpeer.anchors`, `world.named_actors_purged`, `phase.view_mirror` | - | informational server events |

## Not yet explained

- Seven of ten `player.leave_world` have no `conn.disconnect` reason (finding 028, "Open"): the socket closed under
  both sides. A logged close code on the server would tell a browser's background-tab drop from an edge timeout.
