# 928: the player's own new gear was read with the game stopped

- **Where:** `NpcAnimation::equipmentChanged`, `InventoryPreview::update`; `Scene::prefetchNearbyFiles` names cells only.
- **What:** no cell's list names what a player puts on, so the frame that drew a new cuirass read its models and
  textures, on the body and on the inventory's doll. One thing lies in 4 MB of the archives (median; 14 at most).
- **Who:** everyone, at each new kind of armour, clothing or weapon. **Severity:** medium.
- **Fix (OT3-2369):**
  - **Read ahead:** what can be worn in an open window (inventory, container, body, shop), and what lies in the pack, looked at
    every 10 s.
  - **Wait:** the body and the doll keep what they show until the new files are here, 6 s at most (`mwmp/kithold.hpp`). The item is worn
    at once; only the picture waits. What was here once never waits again.
  - **Last in line:** `StreamFS.prefetchIdle` fetches one file at a time, none while a load or a body is waited for or
    the scene has anything queued. The pieces go to the store on the device, not into memory. Nothing on a Save-Data connection.
    `?idleahead=0` turns off the reading ahead and the wait.
- **Proof:** `idleahead.test.ts` (the page) and `idleaheadrules.test.ts` (the rule, compiled), both failed first. s2028 (unrun)
  compares with `?idleahead=0` on one bake. **Engine rebake and page, together.** Live: `sfsIdle=` counts the pieces.
