# 3852: he fell in your friend's duel, and lay dead at home in your story

- **Where:** `openmw/files/data/scripts/mp/actors.lua` `sendHome`.
- **What:** two friends in the Arena Pit, and Bolvyn Venim falls in the leader's duel. The other friend is a step behind: for them he lives, and he waits at home (finding 567).
  The party parts and they walk into his quarters: he lies there dead, on their page alone.
- **How to reproduce:** s2433 56701 (red on 28 December, twice, on engine 32d31525368b).
- **Who:** a friend who watched somebody fall whom the leader's quest had brought to another place: the four opponents of the arena, and everybody else a quest moves. **Severity:** medium: whoever is a
  step behind cannot speak to him at home. The duel itself was not lost, he came to the pit alive and was beaten there.
- **Root cause:** the page takes his body home when that cell's record comes (finding 773), and the engine moves it after the frame. The holder's next pose came first and filed him
  in the cell he still stood in. "Dead here, and the record forgot it: stand him up" (OT3-839) then asked the arena's record, which is older than his death, and nobody asked again.
- **Fix (OT3-3850):** a body sent home is on its way there from that moment (`movedTo`, as for one who walks through a door), so he is filed at home and its record stands him up.
- **Proof:** Lua runner "finding 3852" (red without the mend). By reading and by that test: the page's log shows him sent home and never stood up, not the pose between. s2433 56701 is to be played again on an engine with it.
- **Needs:** engine bake (client Lua; the simulator has the same file).
