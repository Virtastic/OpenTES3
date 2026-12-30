# 2806: what they wore killed them again after every respawn

- **Where:** `MP_DoResurrect` (`openmw/files/data/scripts/mp/player.lua`), `deathwait.lua`.
- **What:** a respawn ends spells, poison and burns, never what a worn thing does all the time. The Whitewalker (Fryssa's robe) costs 5 to 10 health a second in
  frost, the Mantle of Woe 20 where the sun is; Light of Day and the Darksun Shield take 7 and 5 a second from a vampire who has them on.
  Whoever died of it got up in it, and died again until they took it off.
- **Who:** four things of the game, and what a player enchants like that. **Severity:** low.
- **Mend (OT3-3761):** as [2261](2261-up-again-with-keening-in-hand.md) does with Keening and Sunder: it is in the pack when they get up. Everything else stays on. One order takes
  hand and clothes together, for two in one frame would undo each other.
- **Proof:** Lua runner (`wasm-build/lua-tests/run.lua`, "finding 2806"). Not run, not played. **Needs:** the engine image (page Lua). No switch.
