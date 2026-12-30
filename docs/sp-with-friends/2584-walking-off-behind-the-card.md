# 2584: the character could walk off behind the page's own card

- **Where:** `openmw/files/data/scripts/mp/player.lua` (`uimode:`, `uiModeMirrorTick`), `shared.lua` (`holdForPage`).
- **What:** while the page shows a box of its own (the first-join card, a notice, "Connection lost"), the game is meant to be
  held: the page asks for it once, and the game goes into a mode in which the character does not move. That hold got lost while
  the box stayed up:
  - **a character that is already made, on a browser that has not shown them the card yet:** the card opens with the first
    picture, before the line to the server stands. Each step of dialling in ends "the old session" and closes every window, the
    hold with it;
  - **a new character on the ship:** the engine opens no such mode while no window is allowed yet. The game's scripts believed it
    until the next real window or loading screen (the name, the hatch), and then no longer;
  - **a line that drops while a card or notice is up:** as in the first case.
- **What one could do then:** walk, jump, crouch and draw a weapon with the keys, in the live world, with the middle of the picture
  covered. Not look round, strike or click: the mouse belongs to the card. Space and Enter press the card's button and go nowhere
  else, so no key counted twice, no door was opened and nobody was spoken to by accident. In creation nothing is lost by it: the
  ship's invisible walls stand (1587), and the scenes of the opening wait for the player's answer.
- **Seen:** s2196 (24 December) walked 123 to 290 units over the deck with the hold said to be on; in s873 the game said "no
  window" with the card in the picture. The rest is read from the code.
- **Who:** every new player, and everybody on a second computer. **Severity:** low.
- **Fix (OT3-3498):** the game remembers what the page asked last and takes the hold back whenever nothing else is open. Not
  while the game itself asks a question: a new mode would withdraw it.
- **From the review:** when the line drops while the card or the chat is up, the tick that takes the hold back did not run until the
  player was connected again (`movementTick` ends early then), so for that time they walked behind the box. The hold is now taken back
  there too, and only the hold: what the mirror tells the server is still said from scratch after the return.
- **For the scenarios:** many walked with the card up and never noticed. The harness now closes it once the loading screen is gone
  and before a walk; `keepTour: true` keeps it (s99).
- **Proof:** the Lua runner, "finding 2584", with the engine's own window script and the handlers as they ship. Not run yet, not played.
- **Ships with:** the engine image (Lua). No server change.
