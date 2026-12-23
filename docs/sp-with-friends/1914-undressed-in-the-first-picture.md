# 1914: Another player who came into view was undressed in the first picture

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`spawnPuppet`), `openmw/apps/openmw/mwlua/types/actor.cpp` (`_dress`).
- **What:** a new body went into the scene at the start of a frame and got its clothes and armour in the same step, but in the pack. Its own script
  put them on, and what a script orders is carried out at the start of the next frame. So one picture at least showed the person in their underwear, longer where
  frames are long: at the door of a full room, on a slow page. The same at a change of look (a body is made anew for it).
- **Who:** everybody who sees somebody come. **Severity:** medium (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **Fix:** the body is dressed in the step that puts it into the scene, before anything is drawn. Its own script then finds everything on. The files
  are here by then (finding 927). On a page only: the simulator's bodies are dressed as before.
- **With it:** what somebody wears with a lasting enchantment no longer flashes and sounds once when they come into view: the first look at their spells finds it on already, as
  for anybody who was dressed before you came.
- **Left:** where the files of the clothes are still not here when the wait of finding 927 ends, or the server has not yet said what they wear, the body comes undressed as before.
- **Proof:** read, from the order of the engine's work (`LuaManager::applyDelayedActions` runs the orders in turn before the picture); Lua runner, `otherplayers.lua`,
  the checks "1914", for the order in the script; `actor.cpp` compiles in the syntax gate and was read by a second agent. Scenario `s2987` part 3 films it (not played yet). **Not seen in a running game.**
- **Needs:** engine rebuild (C++ and client Lua). **Ticket:** OT3-3007.
