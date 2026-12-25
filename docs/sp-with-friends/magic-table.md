# All magic effects: what the page does, what the simulator decides, what others see

State of 2026-12-23. The three game files and the engine have 141 effects here (numbers 0 to 140).

**How far each line is proven:** *run* = the findings named in that line have a check in the Lua runner or the server suite, which is not every case of the line; *counted* = counted in the game files; *read* =
only read in the code. Nothing in this table was played for it; scenario s2212 is written for findings 1892, 1893 and 1896.

## The ways a spell takes

| from | to | on the page at once | who decides | end and reload | what others see |
|---|---|---|---|---|---|
| your own spell, scroll, used item, potion, food | yourself | the effect itself, with its roll | the page; the simulator puts the same roll on your avatar (*run*, 1371, 1372, 1521) | ends on both by the page's word; saved with the time that has run and the roll (*run*, 312) | the burst, the glow and what changes the look: invisible, chameleon, light, levitating (*run*, 012, 013, 1370) |
| a worn item | yourself | the effect | both bodies wear the item; the page's roll counts (*run*, 1131 for diseases, worn rolls read) | with the item | as above |
| your own spell by touch or at a distance | an enemy | flash and sound only | the simulator: rules on whom (964, 965, 967, 1794, 1891), resist, reflect, absorb | the simulator's | bolt, burst, state of the target (537, 538, 1374) |
| the same | a friend or a stranger | flash and sound only | the server refuses teleports, mind effects, Soultrap, Open, Lock, Telekinesis; harm only in a duel; a stranger's Levitate or Dispel is refused (965) | on the friend's avatar, and from there on their page | the friend sees and hears it since 1893 |
| a blade or arrow that casts when it strikes | an enemy that attacks on sight | nothing (412), also not on the wielder (1892) | the simulator's engine | the simulator's | as a spell |
| the same | anybody peaceful | nothing | the simulator, by the rules for spells since 1891 | the simulator's | as a spell |
| an enemy, a trap, a friend | you | up to a second later: icon, flash, sound (1893) | the simulator, with its roll | ends by the simulator's word (*run*); given back to a new simulator (865) | from the simulator |
| anything | a door or a chest | Open and Lock work at once | the page asks, the server checks the reach (up to 2500 units for loose things, 3000 for placed ones; 005) and keeps the lock | kept by the server | the lock's new state |

## The effects

Counts: S = on oneself, T = touch, G = at a distance; spells and all enchantments together, then potions, then ingredients (*counted*).

| effects | in the game | what is particular | state |
|---|---|---|---|
| Water Breathing, Swift Swim, Water Walking | S 15, T 2; 8; 13 | moves the body: both bodies need it within a tenth of a second (201), else the player is pulled back | read, no fault |
| Shield, Fire, Lightning and Frost Shield, Sanctuary | S 95, T 4, G 1; 16; 14 | glow on others (012); an NPC's too (1374) | run |
| Burden, Feather, Jump, Levitate, Slowfall | S 37, T 11, G 14; 22; 13 | the same roll on both bodies, or the player is pulled back. Jump or Slowfall cast in a fall: the page's body falls, the server allows the speed and its wall for falling is wider (connection.ts) | read, no fault |
| Lock, Open | T 13, G 2 | never on people; the crime of opening is the page's report, as with a pick | read, no fault |
| Fire, Shock, Frost Damage, Poison, Damage Health, Magicka, Fatigue | S 22, T 218, G 129; 2; 16 | bars belong to the simulator; the icon to the page | run |
| Drain Attribute, Health, Magicka, Fatigue, Skill | S 85, T 75, G 99; 18; 155 | 1125, 1126, 1129, 1131 | run |
| Damage Attribute, Damage Skill | S 1, T 81, G 20; 2; 1. Damage Skill once | each body takes it itself with the same roll; only a new avatar body takes over the page's number. Without a duration (Dagoth Ur's) the page never heard of it: **2041** | run |
| Weakness to ... (9), Resist ... (10) | S 197, T 21, G 27; 30; 35 | resisting is the simulator's; the page's own roll no longer decides (ignoreResistances) | read, no fault |
| Disintegrate Weapon, Armor | S 1, T 10, G 13 | worn twice: **1894**; by a trap not at all: **2042** | run |
| Invisibility, Chameleon, Light, Night Eye | S 53, T 1, G 4; 22; 21 | seen by others (013); Night Eye only on one's own screen; made ones with a range: 1690, 1120 | run |
| Charm, Calm, Frenzy, Demoralize, Rally | T 26, G 28 | 413, 881, 962, 964; no humanoid is frenzied for everybody (OT3-169) | run |
| Paralyze, Silence, Blind, Sound | S 11, T 40, G 35; 10; 14 | the fighter's own state on both bodies; twice from one's own blade: **1892**; neither seen nor heard: **1893** | run |
| Dispel | S 10, T 3, G 4; 1; 5 | one roll for both bodies (1372); others' (965, 974). Another's Dispel ended the player's own spells on the simulator only: **2040** | run |
| Soultrap | T 3, G 4 | the soul goes to the first who trapped, into the smallest gem that fits, on the simulator; the page says so (050, 051, 1373). With two traps the second gets nothing, as in the original | read; s1339 |
| Telekinesis | S 5; 2; 3 | 15 to 60 feet in the game, 100 the most one can make: 2400 units; the server's limits are above (005). Not on people or bodies, as in the original | read, no fault |
| Mark, Recall, the two Interventions | S 14; 3; 1 | never through a friend's hand | read |
| Detect Animal, Enchantment, Key | S 19; 3; 14 | drawn on one's own map from what stands on the page | read, no fault |
| Spell Absorption, Reflect | S 64; 10; 9 | the simulator decides once; a reflected spell is not reflected again (254) | read, no fault |
| Cure ... (5), Remove Curse | S 28, T 12, G 4; 11; 24 | a friend's cure reaches the sheet (260); quest patients (480) | run |
| Restore ... (5) | S 125, T 80, G 1; 62; 72 | bars: the simulator's word only (248). A friend's healing hand showed nothing: **1893** | run |
| Fortify ... (7) | S 638, T 40, G 5; 77; 68 | one cast is one effect however often it is told (359, 1371) | run |
| Absorb Attribute, Skill | T 32, G 16 | an enemy's: **1895**; one's own blade's: **1896** | run |
| Absorb Health, Magicka, Fatigue | T 16, G 7, S 2 | paid once, by the simulator (265) | s1608 |
| Turn Undead | T 4, G 5 | 1794 | run |
| the 18 summons, and 2 empty numbers of the add-ons | S 62 | made on the simulator, for the caster's avatar; through doors (084, 107); never against friends (525); gone with their caster's effect; one that a worn ring made stayed behind at a logout (1898) | run in part |
| Command Creature, Humanoid | T 4, G 13 | humanoids never on shared people; peaceful placed creatures never (881); through doors with the caster (749); it ends when the effect ends, on the simulator | run in part |
| the 11 bound things | S 49 | made on both bodies, never kept, never in a chest; what was in hand before comes back (133) | run |
| Extra Spell | none | nothing in the game uses it | counted |
| Corprus | S 4 | worsenings are kept (134); the rest belongs to finding 1782 | read |
| Vampirism, Sun Damage, Stunted Magicka | S 4; 0; 1 | abilities, not effects that run out: they come with the spell list; sun by the weather where the vampire is (597) | read, no fault |

## What stays

- An enemy with a Fight of 80 or more takes a strike enchantment in the engine, and no rule on whom is asked (1891). Those are the enemies one may strike anyway.
- What the simulator lays on a player is seen up to a second later than in the original: it looks once a second.
- An effect that lives for less than that second (duration 0: Clutterbane, the Daedric Crescent, Stendarr's Hammer) can come and go between two looks: the
  bars and the items are right, the icon and the flash may be missing.
- What was running before (a login, a new body, a door, a simulator that started again) comes without flash and sound: the simulator counts it as the player's own (1897).
