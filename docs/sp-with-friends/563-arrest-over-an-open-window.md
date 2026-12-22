# 563: a guard's arrest over an open window

- **Where:** `scripts/mp/player.lua` `MP_OpenDialogue`, `scripts/mp/shared.lua` `closeOwnedWindows`.
- **What the player sees:**
  1. You steal, then open a trade (or training, a companion's pack, a pocket you are picking) before the
     guard gets to you. He arrests you over that window. You pay, and the trade window is back. What you buy
     or sell in it now is not recorded: the goods or the gold are gone at the next login.
  2. With 1000 gold or more on your head, the guard starts his speech over about every 8 seconds while you
     are still reading it.
- **Who:** a wanted player only. **Severity:** medium (1 can lose items; it needs a trade in the seconds
  before an arrest), low (2).
- **Root cause:** vanilla pauses the game in every window, so a guard never arrives while one is open. Online
  the arrest was pushed on top. When it ended, the engine showed the window under it again with an empty
  target (`popGuiMode` calls `uiModeChanged` with no actor), and `player.lua` opens a trade session only for a
  window that names its NPC. For 2, the sim peer's guard stands beside a player he may pursue (bounty 1000+)
  and reaches them again at every 8 s cooldown; each time the client started the dialogue again.
- **Fix:** the arrest first closes every window that belongs to an NPC or a container, so the trade is
  reported and ends there. A guard who is already talking to the player does not start again. The map and the
  pack stay as they were.
- **Proof:** Lua runner, the `finding 563` checks run the real handler and the real `omw/ui.lua` against a
  model of the engine's window stack (6 failed first). Not run in a browser and not seen in the live log. Needs
  an engine rebake. Plane OT3-1948.
