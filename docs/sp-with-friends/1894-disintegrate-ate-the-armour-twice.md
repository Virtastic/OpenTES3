# 1894: Disintegrate Armor and Disintegrate Weapon ate a player's things twice

- **Where:** `global.lua` `MP_SelfActiveSpells` and `MP_AvatarActiveSpells`.
- **What:** a player has two bodies: the one on the page and the avatar that the simulator moves. Whatever temporary effect lands on one is laid on
  the other too. For a Disintegrate that is wrong: the simulator wears the avatar's armour and sends the state of each piece, and the
  page, with the same effect on it, wears its own from about the same start. The server keeps the lower figure of the two.
  - An effect of one second (the spells and scrolls of that name, 6 to 30 points; Mehrunes' Razor) reaches the page when it is over, or nearly so:
    the page takes it off again after the worn state has come, and up to twice the damage stands.
  - A longer one (a draugr's curse, 15 s) goes on for up to a second longer on the page.
  - An effect that runs on over a login goes from the page to the new avatar in the same way: both wear.
- **Who:** everybody online whom an enemy with Disintegrate strikes. **Severity:** medium (repair costs; a piece can break that should have held).
- **Fix (OT3-2991):** the second body gets the effect at a size of 0: icon and time stay, nothing is worn twice. The state of the items travels as before.
- **Changed by finding 2042:** the size stays as it is, and the page wears nothing while a simulator does. At size 0 a trap's Disintegrate wore nothing at all.
- **Proof:** Lua runner, "finding 1894" (run against the code from before: fails). The double wear itself is read from `spelleffects.cpp`, `avatarItemStatesTick`
  (every 2 s) and the merge in `playerstate.ts`; not played.
- **Needs:** engine rebake and peer rebuild (client Lua runs in both). The live build 8093645c has the fault.
