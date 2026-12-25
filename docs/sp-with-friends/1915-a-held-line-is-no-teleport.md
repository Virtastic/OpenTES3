# 1915: A friend who runs fast was teleported after every stall of a bad line

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (the distance snap, the wedge check).
- **What:** the socket never loses a pose, but a lost packet holds everything behind it until it has been sent again, half a second and more on a long line, and then all of it
  comes at once. A friend's copy that is then more than 256 u behind was teleported to them. At 300 u/s, a common run, it takes a stall of 0.85 s. At 450 and more (high Speed and
  Athletics, a potion, the Boots of Blinding Speed) every stall did it.
- **Second:** the check for a copy that is wedged asked whether the friend stands *now*, not whether they stood for the second it looks back on. A line that held and then gave everything put the friend
  further off in that second, and a copy that was running after them was teleported as wedged.
- **Reproduce (model):** `lua5.1 wasm-build/lua-tests/slowfriends.lua`: another player's stream as their page sends it, the server's 66 ms step, a line of 250 ms each way with 3 % of its packets
  lost, on the slow page of finding 1405.
- **Who:** whoever plays over a long or bad line, looking at fast friends. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **Fix:** near by, a friend's copy runs on while the gap is no more than they run in 0.9 s. It goes a quarter faster than they do and catches up when they slow down. A step in the stream itself (a door, a respawn) is
  a teleport as before, and so is a copy that makes no way for 0.7 s. NPCs are as they were.

| friend, page | teleports a minute | way walked back a minute | off by, half of the time |
|---|---|---|---|
| 450 u/s, 15 frames | 19.3, now 0.0 | 542 u, now 239 | 247 u, now 321 |
| 450 u/s, 60 frames | 6.3, now 0.1 | 134 u, now 68 | 228 u, now 280 |
| 600 u/s, 15 frames | 23.1, now 0.0 | 795 u, now 329 | 329 u, now 428 |
| 600 u/s, 60 frames | 22.8, now 0.1 | 341 u, now 105 | 263 u, now 373 |

- **The last word of a movement is not lost:** forty lives of thirty seconds at random (walk, run, turn, sneak, draw, jump, strike, doors) over the three lines, at 60, 15, 5 and 3 frames: 479 of 480 copies end
  where and as their friend stands, the last 22 u off (a copy walks from 24 u). Of 111 jumps 102 to 111 are shown and of 56 blows 52 to 55, none twice. Ten of them run with the Lua runner ("last word").
- **The price:** the copy is about a fifth of a second further behind while the friend runs.
- **Not a fault, by the same model:** at a walk and a common run, over a line of 250 ms there and back with 3 % lost, there is no teleport. The copy is behind by the line's own delay, and goes back 4 to 9 u at a stop on
  a page of 15 frames, as an NPC does.
- **Finding 1407 is kept:** after a pause of the watcher's own page a friend's body is still put in place at once (off by 115 u at p95). A door taken in or just after such a pause is remembered until its
  teleport has gone out, also when the cooldown refuses the first try: 25 times of the door, two distances, 0.63 s at worst, no picture of a body running at the wall (208 and 248 without the memory).
- **Proof:** Lua runner, `slowfriends.lua`, the checks "1915" (the four fast ones fail on the old numbers in the table). Not seen in a running game or on a real bad line.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-3055.
