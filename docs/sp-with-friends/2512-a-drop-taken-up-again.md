# 2512: a drop taken up again counts once over a dropped line

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`unackedTakes`), `reconcile.lua` (`withStoredPack`).
- **What the player notices:** after a dropped line their pack and the ground did not always agree about something they had just laid down and taken up again.
- **Who:** rare; it needs the line to fail in that moment, on a page that stays open. **Severity:** medium.
- **Root cause:** the page's note about the pickup did not live as long as the drop it belongs to.
- **Mend (OT3-3513):** the note lives as long as the drop waits in the outbox, and the pack of the page that comes back is reckoned with it.
- **Proof:** Lua runner, "finding 2512". Found by reading. Not run yet, not played. **Needs:** an engine bake (client Lua). **Related:** 074, 1502, 2500 (its "Left").
