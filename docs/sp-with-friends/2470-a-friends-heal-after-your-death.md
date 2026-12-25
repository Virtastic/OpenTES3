# 2470: A friend's heal that came just after your death left your body lying there

Mended (OT3-3149). Until 24 December this stood on the page of finding [1926](1926-arrows-and-spells-over-a-bad-line.md), which is about arrows (OT3-3110). The code and the Lua test still say "1926": the note in `combat.lua`
and the checks in `wasm-build/lua-tests/run.lua` were written under the old number and are the scripts of the release head, so they stay as they are.

- **What was wrong:** the simulator put it on the dead body. The engine applies a spell to a body that is still falling, so the body had health and stayed dead. The server took the death for over; when the owner's page had told it twice more, 5 s
  apart, it stood the owner up, and the body on the simulator went on lying there until the next respawn. Enemies left them alone and their blows did nothing.
- **Who:** a player who dies as a friend's or a stranger's heal is on its way; the slower the line, the more often. Where a fallen player waits for help (`[rules] downed`), the server revives them by its own way and this did not come up for the party. **Severity:** medium.
- **Now:** a player's dead body takes no spell and no blow, as any other dead body (OT3-1163). The death runs its course.
- **How sure:** `wasm-build/lua-tests/run.lua` ("1926") runs the drop; without the mend the heal lands on the dead body. What the engine and the server then do is read from their code. Not seen in a running game. **Needs:** the peer image.
