# 1677: single player, the graphics card lost with a window open: no save was made, and the game went back to the last one

- **Where:** `openmw/apps/openmw/mwstate/statemanagerimp.cpp` (`rescueSave`, `quickSave`).
- **What:** when the browser takes the graphics card away, the page has the engine write an "Autosave" before it reloads (finding
  1086). That followed the rule for F5, which refuses while any window but the main menu or the rest window is open: inventory,
  container, shop, book, journal, map, conversation. The panel then said "The game goes back to your last save."
- **How to reproduce:** play the free demo without saving, open the journal, lose the graphics card.
- **Who:** single players. Live, 4 single-player sessions in 400 hours lost their card (1086); how many had a window open is not
  in the log. Online nothing is lost: the server keeps the character. **Severity:** medium: rare, up to hours of play.
- **Root cause:** F5 refuses because the open window would be missing after loading. Here the page goes away in any case, and nothing
  in such a window changes the world before its button is pressed.
- **Fix (OT3-2899, engine):** the rescue save has a rule of its own. It refuses only while something waits for an answer that
  could never be given in the loaded game (a script's message box, a choice in a conversation), and in a level-up, jail, character
  creation or a loading screen. An open conversation is ended first as "Goodbye" does it, so that a bribe does not become permanent.
  F5 is unchanged.
- **Proof:** `server/test/sprescuesave.test.ts` reads the rule from the source; the file passes the syntax check. **Not run:** s2077 now
  has the journal open when the card goes, and needs the next engine build.
- **Left:** a story film, a rest in progress and a level-up behave as before.
