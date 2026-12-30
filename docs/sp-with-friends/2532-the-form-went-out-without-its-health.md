# 2532: a page closed in the second after a change of form left the health of the other form

- **Where:** `openmw/files/data/scripts/mp/identity.lua` (`identity.tick`).
- **Seen:** not in a run; found by reading, beside finding 2531 (OT3-3537). The live build and the Christmas release have it.
- **What the player sees:** they turn into the wolf, or back, and the page is closed or crashes in that second. From the next login on, or from the next dawn, their maximum health is half of what it was. If the
  change was into the wolf it can be double instead.
- **Who:** werewolves, and whoever wears the Ring of Hircine; alone too. **Severity:** medium, rare. At level 1 the login repairs it.
- **Root cause:** the form is part of the look, which is looked at once a second. The maximum is looked at four times a second. The login reads the stored maximum as that of the stored form.
- **Fix:** the form is looked at together with the bars, and a change sends the look in the same frame, ahead of the bars.
- **Not covered:** a maximum the server passes over because the simulator has just fallen silent is said again after eleven seconds; a page closed in that time has the old fault.
- **Proof:** Lua runner "finding 2532": both directions, and that the look goes out once. Green on 27 December, red on the code before. Not played. Engine image (client Lua).
