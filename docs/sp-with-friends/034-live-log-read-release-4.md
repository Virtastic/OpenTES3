# 034: The release 4 live log, read (pass 12): one new recurring client line, made a known quirk

| | |
|---|---|
| Category | live log read (queue item 3 of the standing agent) |
| Severity | n/a: the register; one fix (ee0c87f4e) |
| Status | done for `docker logs --since 3h opentes3-mp` read 2026-12-01 13:05 UTC (release 4: 7cff872c, engine c856c5954f86; the container started 12:48:53 UTC; 577 lines). Copy: ~/opentes3-work/sp1063l/mp.log |
| Ticket | OT3-1063 |

Read as pass 11's register (finding 031): every warn/error server event grouped; client.log texts grouped after
normalising times, numbers and ids; simpeer.output lines with an engine E/W tag or error/warn/fail in them grouped.
Quiet: one player in the world (a hidden tab in chargen on the prison ship since the deploy) and two `?nomw` demo
sessions.

## New: fixed

| Line | Count | What it is |
|---|---|---|
| `[E] Failed to open video: Resource 'video/new_game.webm' not found` | 2 (both `?nomw` demo sessions; none from a retail session in 30 h) | openmw.cfg's Morrowind fallbacks are shared by every boot, so the Example Suite demo's New Game asks for Morrowind's intro video, which it does not have; the game starts without it. With finding 029's fix (cb7dfc804: an E-tagged line is logged at error) each demo new game would have put an error line in every scan. ee0c87f4e: that exact line is a known quirk at debug (`core/clientquirks.ts`); any other missing video keeps its level |

## Still there, expected on release 4

Release 4 (7cff872c) does not carry the pass 11 fixes (they wait on branch ot3-fan-sp1063k), so these are as finding
031 classified them: `Failed parsing technique 'edgeaa'` on every boot (finding 026, e0a2ba654), the demo's weather
meshes at E (known quirk once cb7dfc804 is in).

## Harmless: documented

| Line | Count | Why |
|---|---|---|
| `engine.hash_mismatch got 7b1f2acfa470 canonical c856c5954f86` | 1 | a tab loaded before the 12:50 deploy redialled the new world on its old engine (`[engine] enforce` is warn); a reload takes the new engine |
| client `session state: Reconnecting / Connecting` at 12:48:50-58 | 1 session | the deploy's restart; it rejoined in place (`player.resume`) 5 s later |
| `sim.state off -> starting`, then `up` after 6.4 s | 1 | the peer's boot after the deploy |
| `conn.auth_failed register account already exists` (127.0.0.1) | 1 | the peer's own register-then-login rung |
| `auth.sso_failed unknown_provider nosuchprovider` | 1 | the deploy's probe, as on release 3c |
| `auth.sso_failed invite_required no invite code` | 1 | a visitor without an invite (UAT: invite-only), refused as designed |
| `[preflight] warn: software renderer ANGLE (Microsoft Basic Render Driver)` | 1 | a machine with no GPU driver; the page warns, as designed |
| `[telemetry] ... hidden=1 fps=0.0` | 191 from one tab | a background tab's beacon every 5 s; as in 031 |

## Not yet explained

Nothing new. The closes of finding 028/032 will carry `conn.close` lines once b35ea7186 is live.

## Pass 13 re-read (2026-12-01 13:16 UTC)

- Read the same container: still release 4, engine c856c5954f86, up since 12:48:53. The log now has 781 lines
  (copy in ~/opentes3-work/sp1063m/mp.log).
- Nothing new since 13:05. The quiet world added `econ.pass` and telemetry lines only.
- Two info-level peer lines from the boot are now classified as harmless:

| Line | Count | Why |
|---|---|---|
| `script enable note: misc_soulgem_petty id=@0x9a ... cell=0,0 -> ObjectEnabled`, then `OUTBOUND DROPPED: ObjectEnabled why=unaddressable misc_soulgem_petty` | 1 per peer boot (also in the release 3c and older logs) | The peer's boot disables two of its own runtime-made objects (an `@` id has no network address). `objects.lua` drops the outbound echo, as designed |
| `script enable note: (not loaded) ... script=BMStartUpScript` / `chargencollision - extra ... CharGenDisable` | about 40 per peer boot | The start scripts' Enable/Disable on cells the peer has not loaded, relayed as `ObjectEnabled` facts: the normal boot path |

## Pass 15 re-read (2026-12-01 14:02 UTC)

- The container is the same: release 4, engine c856c5954f86, up since 12:48:53. The log now has 1,470 lines (copy in
  ~/opentes3-work/sp1063o/live-mp.log).
- No `conn.cell_load_flood`, `far_travel_flood` or `cell_change_refused` lines, on this release or on release 3c.
  Finding 042 is fixed from a reading of the code, not from a live trip.
- Nothing needs a fix. The new lines are classified below.

| Line | Count | Why |
|---|---|---|
| `engine.hash_mismatch got 7b1f2acfa470` | 7 in all | The tab loaded before the deploy, in a hidden tab in chargen, redialled at 13:25 and 13:26. At 13:35, after 9 minutes away, `resume token expired`, then `login ticket expired`. Then `auth dead-end ... asking the page for a fresh ticket`, and the page booted the new engine (session tn9feqxv, no mismatch after). A second old tab (77.69.184.118, 13:54) followed the same path. The reload path works |
| `ws.pong_timeout_drop` | 2 | The same player's socket went silent for 50 s, 50 to 55 s after a rejoin. The IPv6 privacy address and the IPv4 address changed between sessions (a network change or sleep). The browser answers protocol pings even in a hidden tab, so this is the network, not the page. `silentMs` is logged once finding 032's b35ea7186 is live |
| `player.leave_world` with no `conn.close` (13:25:52, 13:26:03, 13:48:23) | 3 | Closes from the client side. The reason line arrives with finding 032 (unbaked) |
| `conn.binary_before_in_world` (type 2) | 1 | Finding 028 (83346416c, unbaked) |
| `[preflight] refused: touch-only` (Android Opera) | 2 | A phone visitor, refused as designed |
| `auth.invite_redeemed`, `frontdoor.character_provisional` x3 | 1 account | A new invited account (UAT) made three provisional characters in 30 s while the page refused the phone |

## Pass 22 re-read (2026-12-01 15:51 UTC, release 6)

`docker logs --since 3h opentes3-mp`: 583 lines, the container up since 15:23:31 UTC. Nothing new. Warn lines: the
boot's two `config.profile_check` warnings (engine.enforce, admin.allow, admin.totp: operator settings), the gateway's
own `register` probe at boot (`account already exists`), one old tab's spent ticket after the deploy
(`engine.hash_mismatch got c856c5954f86`, then `login ticket expired or already used`: the reload path, as in pass 15),
three invite-only sign-ups refused (`invite_required`, one with a wrong 6-character code) and one sign-in URL with an
unknown provider (`unknown_provider nosuchprovider`: a probe, refused). Client lines: telemetry, renderer names, two
`?nomw` demo boots. No engine E/W line from the sim peer.

## Pass 23 (2026-12-01 16:14 UTC, release 6, since 15:51)

Nothing new. 1,111 lines in three hours. Warn/error: four `auth.sso_failed invite_required` (invite-only sign-ups,
by design) and one `client.log` error "wasm streaming compile failed ... Response body loading was aborted" (a page
closed or the network dropped while the engine downloaded). The rest is routine: relay stats, rtt, the peer's output,
`world.named_actors_purged`, `econ.pass`, a dialogue hold. The live peer's class line confirms `[sharing]
scriptClasses` is off (finding 053's note).

## Pass 24 (2026-12-01 16:45 UTC, release 6, the last 40 minutes)

2,760 lines; a new invited player (SaintJiub) played its first half hour in Seyda Neen. New: finding 058 (the census
office's loot logged as unexplained). Known: 13 puts refused at Arrille's and a drop refused (`contain.put_refused`,
`contain.drop_refused`: probation, OT3-1102, fixed unbaked by 1d3e25fff), one `merchant_gold_refused exceeds_paid 329`
(the refused trade's purse op, finding 030's class), one `quest.dropped MemberVarUpdate cell out of reach` during
creation, one `weather.region_not_here` from the census office, invite-only sign-ups refused (20 `auth.sso_failed`:
`invite_required`, `provider_refused`, then the sign-in rate limit for one address), one old tab's spent ticket, one
aborted engine download. Copy in ~/opentes3-work/sp1063x/live-mp.log.
