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
