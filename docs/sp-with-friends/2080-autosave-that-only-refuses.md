# 2080: "Autosave when resting" could be switched on online, and then only brought a refusal

- **Where:** Options > Prefs; `waitdialog.cpp` `startWaiting`; `statemanagerimp.cpp` `saveGame`.
- **What:** online the server keeps the save, so `saveGame` answers every request with "Saving is disabled in multiplayer. Your
  character is saved on the server, continuously." The page starts with autosave off for that reason (finding 347), but the box
  in Options is live. Once ticked, the message came at every Rest and every Wait, and the choice was remembered.
- **Who:** a player who ticks it to be on the safe side. Friends see nothing. Nothing is lost.
- **Severity:** low.
- **Fix (OT3-3172):** the wait dialog does not ask for an autosave online, and an online start drops the choice saved before.
  Single player keeps both, in its own store. The box is still shown online and does nothing there.
- **Proof:** `server/test/autosaveonline2080.test.ts`. Not played.
