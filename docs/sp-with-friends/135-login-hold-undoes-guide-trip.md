# 135: A guide's trip bought in the first seconds after a login was undone, fare paid

| | |
|---|---|
| Ticket | OT3-1435 (child of OT3-1063) |
| Where | client `global.lua` `restorePositionTick` (the 8 s post-login restore hold), `player.lua` `inputTick` / `UiModeChanged` / `MP_SessionReset` |
| Who | a player who logs in (or is rejoined after a server restart) beside a guide, shipmaster or caravaner and buys a trip within about 8 s; also any player rejoined in the same page after a restart who had already moved once |
| Severity | low: rare for a human (8 s), but the fare is paid and the player stays where they were |
| Status | fixed, unbaked (client Lua; OT3-1435) |

## What

On a login the client re-asserts the stored position every tick for 8 s (`restoreTarget`), to beat
the engine's own late placement. It lets go on a movement key (`mpPlayerTookControls`) or on a
script's move of the player (OT3-722). A Travel service teleport is neither, so the hold put the
player straight back: s1243 on hbada13b8 (webgpu, first try) shows A `caldera, guild of mages ->
balmora, guild of mages -> caldera, guild of mages` in 56 ms, 7 s after the rejoin that followed the
server restart; the bot's wait for the trip timed out with the conversation lock released on the
cell change. Second fault: `tookControlsSaid` was set once per page, so after a server restart's
rejoin in the same page, the hold could not be released by a key either.

## Reproduce (old code)

Log in standing beside Masalinie Merian, open Travel and take Caldera within 8 s: the loading
screen runs, the player is back in Balmora's guild, 13 gold gone.

## Fix

Opening a Dialogue or Travel window ends the hold like a key does (the engine's placement never
opens a conversation), and a session reset re-arms the once-per-session release so the next
Joined's hold is released by the player too.

## Proof

Lua runner: one check (the release sits in `UiModeChanged` before the page-hold early return) and
the session-reset check extended; 4264/2 before, 4266/0 after. Scenario: s1243 (its return ride
after the relog and restart). Needs the engine rebake (client Lua is baked into openmw.data).
