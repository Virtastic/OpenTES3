# 469: a relog restarted a quest's script without the NPC it was started on

- **Where:** `quests.lua` (`diffGlobalScripts`, `MP_GlobalScriptsSync`), `luabindings.cpp` (`globalScriptTargets`,
  `startGlobalScript`), `globalscripts.cpp` (`addScriptOnRecord`), `server/src/core/quests.ts` (`scripts`, `sendScriptsSync`).
- **Who:** everyone, alone too, who logs out (or whose server restarts) between the line that starts such a script and its end.
- **What:** `StartScript` in a dialogue result runs the script on the speaker, and its orders without a ref mean that NPC. A
  vanilla save keeps the target. Our character record kept the script and its locals (OT3-278), not the target, so the relog
  started it on nobody. Such an order then throws ("no implicit reference") on every frame and nothing after it runs.
- **Retail scripts that need it (8):** KarrodMovement (TR_Champion 20: he waits a game day, so a relog in between is likely; his
  duel stops at `AiWander`, one line before `Karrod->StartCombat Player`), HelsMoveScript (TR_Champion 80), IngmarTeleport
  (BM_Ingmar 45/60), MirisaTeleport (BM_Meadhall 40), ScrollSales (MS_ScrollSales 30), MoveAhnassi (Romance_Ahnassi 80),
  MoveSarandas (town_aldruhn), TeleportTanusea (TT_DiseaseCarrier 50).
- **Severity:** high for TR_Champion (the duel of the Tribunal main quest never starts by itself), low to medium for the rest.
- **Fix (OT3-1879):** the client names the record each running script was started on in `GlobalScriptsUpdate.targets`; the
  server keeps it (`scriptTargets`, dropped with the script) and hands it back in `GlobalScriptsSync.targets`; the engine
  starts the script on that record, found when the script first needs it, as a loaded save does. All eight NPCs are unique.
- **Proof:** `peerglobals.test.ts` and `run.lua` "469" failed first; syn-hooks ok. Not run in a browser.
  Engine rebake (binding and Lua) and server rebuild.
- **Not repaired:** a script already on a record without a target stays on nobody until its line is said again.
