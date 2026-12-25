# The traps: who springs them, who pays

State of 2026-12-23. The three game files place 468 trapped doors and chests with 86 different spells (*counted*). How things pass between the player's page and
the simulator: [who-does-it-table.md](who-does-it-table.md) and [magic-table.md](magic-table.md). *Run* = a check in the Lua runner or the server suite; *read* = only read. Nothing was played for this table.

## What happens, step by step

| step | who | state |
|---|---|---|
| Touching the thing | the page springs the trap, on its player, and takes it off its own copy | read |
| The harm | the page tells the simulator which effects run, twice a second, with their rolls. The simulator's body takes them (006) | run |
| Dying of it | the simulator only; the page leaves one point of health until it says so (1786) | run |
| Resisting, reflecting | the page, once; the simulator takes the result | read |
| For the others | each character has their own trap: one that you sprang or disarmed is still there for a friend (021) | run |
| After a login | a sprung or disarmed trap stays gone for its character (OT3-366) | read |
| The key | takes the trap away as it opens the lock, in the original too | read |
| A probe | the page rolls; its wear and the skill are the page's, the server keeps the result | read |
| People and creatures | never open a trapped door. A companion passes one that their player has opened (524) | run |
| Somebody standing beside | not hurt. The spell reaches one foot, five feet for six of them | read, stays |

## The spells

The numbers are places, not kinds; a spell with several effects stands where its worst one belongs.

| what it does | places | where the harm is counted | state |
|---|---|---|---|
| Fire, frost, shock, poison, health, for a second or longer | 309 | the simulator | run |
| Paralysis | 29 | both bodies stand still; up to half a second later on the simulator | run |
| Silence, Blind, Noise | 28 | both bodies | run |
| Fatigue, Magicka | 20 | fatigue the simulator; magicka the page, claimed as spent | run |
| Drain or weaken an attribute, a skill, health, fatigue, magicka for a while | 51 | both bodies, the same roll | run |
| Damage an attribute for good | 15 | both bodies, the same roll; to be restored with a potion or at a shrine | read |
| Burden | 6 | both bodies, the same roll | run |
| Disintegrate Armor or Weapon | 9 | the simulator. Since 1894 nobody: **2042** | run |
| Soul Trap | 1 | does nothing to a player, in the original too | counted |

No trap on a door or chest has a duration of 0, so none is lost the way the mines of the Forgotten Sewer were (**1787**). A friend's Cure Poison or Cure
Paralyzation did not help against a trap: **2040**.

## The hardest

| place | trap |
|---|---|
| the Hlaalu and the Redoran vaults in Vivec, 4 doors | 50 to 150 shock at once, five feet wide |
| 17 places with Potent Poison | 20 to 40 a second for 5 seconds |
| Mournhold, Craftsmen's Hall, 1 chest | 20 to 30 frost a second for 10 seconds |
| Bamz-Amschend, 2 places | 5 to 10 poison a second for 50 seconds |
| 35 places with `trap_poison00` | 1 to 5 poison a second for 60 seconds |
