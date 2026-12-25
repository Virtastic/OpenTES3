# 1783: a Cure Common Disease did not end a vampire's or a werewolf's blood disease in its first three days

- **Where:** `server/src/core/playerstate.ts` `spellRemovable`.
- **What:** who is bitten by a vampire or a werewolf carries a common disease first (`vampire blood <clan>`, `werewolf blood`, spell type 3).
  For three days any Cure Common Disease ends it: a potion, a scroll, a shrine, a healer. That is the game's only warning and its only
  way out. The server guards vampirism, lycanthropy and Corprus against a page that simply says they are gone, and did so by the
  beginning of the spell's name. The blood disease was caught by that rule in both modes, `observe` too, and handed back.
- **Result:** the potion is drunk, the disease leaves the magic menu and is back a second later, without a word. The days are
  counted from the beginning again, and then the character turns.
- **Reproduce:** be bitten until the menu lists the disease; drink a Cure Common Disease potion; look again.
- **Who:** every player bitten by a vampire or a Bloodmoon werewolf who wants to stay as they are. A friend's cure by touch worked: the
  simulator reports that one (finding 260). **Severity:** high. Live build: has the same rule.
- **Why no scenario saw it:** the harness accepts every removal.
- **Fix (OT3-2971):** a spell of the common disease type is judged like every other disease: a cure the server saw ends it, and under
  `enforce` a page's bare word still does not. What has broken out (abilities, curses) and Corprus stay guarded. The change itself still
  takes the blood as before.
- **Proof:** `curecauses.test.ts`: two new tests under `enforce` (a potion used up, for each kind of blood) fail on the old code;
  28 of 28 pass now, and the test that a bare removal is refused still holds. Not played.
- **Not repaired:** who turned against their will. The game's own cures (Molag Bal's shrine, the Skaal's ritual) are open to them.
- **Needs:** server.
