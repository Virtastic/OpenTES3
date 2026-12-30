# Who does it: the page, the simulator, both, or nobody

State of 2026-12-23. In the shared world two engines run beside each other for every player: the one in the browser (the **page**) and the one on the
server (the **simulator**), where the player has a second body. Everything a fight, a spell, a trap or a touch does must be done by exactly one of
them. Two faults are possible: both do it (paid twice), or each leaves it to the other (it does not happen).

**How far each line is proven:** *run* = the finding named has a check in the Lua runner or the server suite; *read* = only read in the code. Nothing
was played for this table. Spells, effect by effect: [magic-table.md](magic-table.md).

**The rule in one sentence:** the simulator does whatever changes health, things or people; the page does what only the player's own screen can know
(falls, lava, water, traps, their own spells on themselves) and claims it; everything else on the page is picture and sound.

## 1. On being struck

| what | a player | an NPC or creature | state |
|---|---|---|---|
| Damage of a blow or shot | simulator; the page gets the bar, the flash and the stagger (430, 573) | simulator | run; the page struck too: 1784, 1785 |
| Wear of armour and shield | simulator; what breaks comes off on the page (1532) | simulator | run |
| Blocking: the roll, the fatigue, the skill | simulator; sound and gesture on the page (575) | simulator | run |
| Gain of the armour skills | simulator counts, the page books it, once | nobody, as in the original | run |
| Enchantments that strike | simulator (412, 1892); rules on whom (966, 1891) | simulator | run |
| Elemental shields of the one struck | simulator; the page plays the sound (1617) | simulator | run |
| Reflect and absorb | simulator, once; for a trap the page | simulator | read |
| Harm of an enemy's spell | simulator. The page took it once more: **1786** | simulator | run |
| Attribute or skill damage of a spell | each body takes it with the same roll. Dagoth Ur's, over in one frame, reached only the simulator: **2041** | simulator | run |
| Dispel by somebody else | the simulator rolls; the page kept the player's own spells: **2040** | simulator | run |
| Disintegrate | simulator, also for a trap: **2042** | simulator | run |
| Knockdown and knockout | simulator; shown on every page (382) | simulator | run |
| Disease or poison caught by a blow | simulator, handed to the page | simulator; never from a player (434) | run |
| Disease caught by searching a body | page (1573) | does not happen | run |
| Falls | page, claimed; a friend's copy never pays (576) | simulator | run |
| Lava, hot oil, crushers | page, claimed (701) | simulator | run |
| Breath | the page shows it, the simulator takes the health; the water is the player's own (916) | simulator | run |
| Sunlight on a vampire | simulator, by the weather where they stand (597); the page only shows it | simulator | run |

## 2. On striking

| what | who | state |
|---|---|---|
| Hit or miss | simulator; the page plays the miss (OT3-1093) | run |
| Wear of the weapon and the bow | simulator. The page did it as well: **1788** | run |
| Charge of a weapon that casts as it strikes, and the Enchant skill | simulator (412) | run |
| Charge of a used ring or amulet, a scroll read | page | read |
| The arrow or throwing star that is spent | each body from its own quiver, one per shot (535); the record counts it once | run |
| The arrow found again on the body | simulator, for the one who shot it (294, 295) | run |
| Gain of the weapon skill | simulator counts, the page books it, once (OT3-447) | run |
| Sneak attack | simulator deals it, the page says so (308) | run |
| Soul trap | simulator fills the gem, the page says so (051) | run |
| Health, magicka or fatigue stolen by a spell | simulator, once (265) | run |
| Attribute or skill stolen by a spell or a blade | simulator reports it, the page puts it on (264, 1896) | run |
| Fatigue a swing costs | both, and the simulator's bar counts: once | read |

## 3. Traps, touch, blasts, scripts

| what | who | state |
|---|---|---|
| Trap on a door or chest (468 in the game, [trap-table.md](trap-table.md)) | page springs it, the simulator takes the harm (006); each character has their own trap (021) | run |
| Its blast on somebody beside | nobody; it reaches one foot, five feet for six of them (the Hlaalu and Redoran vaults, Ashalmawia, Dubdilla) | read, stays |
| Lockpick, probe and their wear | page; the server keeps the lock | read |
| Proximity mines and their bolts (14, Forgotten Sewer) | page; the harm got lost: **1787** | run |
| Touch and distance spells at an enemy | simulator; flash and sound on the page | run |
| An area spell that catches a friend or stranger | the simulator, for the kinds of harm a duel allows; else nobody is hurt (962, 977) | run |
| An area spell that catches somebody peaceful | the simulator, in a private fight (966, 1616) | run |
| A script that hurts the player (Keening, a curse) | page, claimed (OT3-622) | run |
| A script that casts at the player (shrines, runes, rugs) | page casts, the simulator's body takes it as well | run |
| A script that casts for an NPC | simulator, on the page's word where the script is the player's own (OT3-291) | run |
| A blast by a script on both engines (four rings in Bloodmoon) | simulator, 1 point | read |

## 4. The same alone, with a friend, in a private fight, and at a handover

| moment | what is different | state |
|---|---|---|
| Alone | nothing: the simulator rules the body there too | read |
| A friend beside you | their blows and spells are the simulator's as well. On your page their body and yours never hurt each other (961, 962) | run |
| A fight begun in private | the opponent is a copy on the simulator, for you and your party; every line above holds for it | read |
| The first moment in a cell | nobody is marked as the simulator's yet: the page asks "does somebody simulate this world" instead (1467, 1433) | run |
| A swing half done at the handover | ended with the handover (1785) | run |
| A creature that follows over a border | stays the simulator's: there is one simulator for the whole world | read |
| The simulator gone | the page rules the player's own body: it takes falls, breath and wear itself. It also moves the NPCs, and whoever fought hurt the player for real while the player's blows at them did nothing: **1789**. Now neither hurts the other, by spell either and in no cell entered meanwhile (**2139**); the page makes no creature of its own (**2138**) | run |
| The line gone | the same; every copy ends its fight (1904) | run |
| The simulator back | effects go back on the body with the time they had run (865), wounds and quarrels of the NPCs too (862, 863, 864) | run |

## What stays

- A blast that starts on the page (trap, mine) does not hurt a companion beside the player. The server cannot check such a claim, and the original's own
  companions die of it.
- The page still shows the first half second of a trap's harm before the simulator has it.
