# 912: a second click on an item said "Someone got there first" while the item landed in the pack

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`onItemActivate`).
- **What:** picking up a loose item asks the server first and the item moves when it answers. Until then it still lies
  there. A second click asked a second time, and the server refused that one as "gone": this character had just taken it.
- **Result:** the item is in the pack and the screen says somebody else was faster. Nothing is lost or doubled.
- **How to reproduce:** click twice within the round trip (easy at 300 ms, certain at 2 s).
- **Who:** anyone with a slow connection. **Severity:** low.
- **Fix (OT3-2377):** while an item's first request is unanswered (10 s at most) another click on it does nothing.
- **Proof:** Lua runner "finding 912", seen failing before. Engine rebake.
- **Checked along the way, no defect:** a second click on an NPC asks twice, and the second grant is ignored or given
  back.
