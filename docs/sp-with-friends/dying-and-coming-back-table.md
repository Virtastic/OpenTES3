# Dying, and coming back: every place and every way

Read in the code and the original's scripts on 25 December, for a player alone online and among friends. **Nothing was run or played for it**, unless a page named
here says so. Findings with a number up to 2803 were known before; those pages say how far each is proven. The story fights one by one, played by
models, stand in [dying-in-a-story-fight.md](dying-in-a-story-fight.md). In single player a death is the original's: load a save.

## What holds for every death

| What | How it is | Verdict |
|---|---|---|
| The wait | 60 seconds lying there. It runs on the server: a reload, a lost line or a restart of the server neither skips nor lengthens it | fine (722, 2117) |
| Where one gets up | 1. the arrival spot of a place no door leads into, while its quest is open (692); 2. outside the last town door they went in by; 3. the operator's point; 4. the nearest shrine; 5. where they fell, out of the water | fine but for the cases below |
| From Solstheim | Fort Frostmoth, once a building there was entered; before that the last town on Vvardenfell, and the boat again | fine: the first errand leads into the fort |
| Bars | full; half for a second death within five minutes, from level 5 on | by design |
| Things carried and worn | all kept, nothing falls from the body | fine; Keening and Sunder leave the hand (2261), worn things that kill go into the pack (**2806**) |
| Gold, skills, level, bounty | kept as they were | by design |
| Spells, poison, burning | over with the death | fine |
| Damaged attributes and skills | stay damaged, as after a fight one survives | as the original; a Strength near 0 is the bad case, below |
| Diseases, corprus, vampirism | stay | as the original |
| Summoned creatures | gone with the death | fine |
| Companions, hirelings, pets, somebody one escorts | stay where one fell and wait there, as after a Recall (025); one's own script or a friend can bring them on (296, 414, 741) | fine, but one has to go back |
| The enemy | drops the fight, does not begin one for 5 seconds after the return (2430: longer, by a switch), and is whole again when one comes back | fine |
| Quest steps | none is taken back or failed by the player's own death | fine; errands with a clock below |
| Friends in the party | are told, can raise the fallen with a healing spell during the wait, and their win counts for the fallen too (693) | fine; two exceptions, 1180 |
| Strangers | see the body lie, then gone; their win is their own | fine |

## By place, the main quest first

| Where | Where one gets up, and can one go on | Loop? | Verdict |
|---|---|---|---|
| Ilunibi, the caves and tombs, Kogoruhn, the citadels | last town; the way back is open, who was killed stays dead for the quest | no | fine |
| Ghostgate, inside the fence | outside the tower one slept or traded in | no | fine |
| Dagoth Ur's citadel, the two doors he opens | last town; the doors stay open for whoever has beaten him | no | mended: 690 |
| Akulakhan's chamber | last town, and the whole way down again; he stands whole, a friend's win counts | with Keening in the hand: yes | mended: 2261, 690; 1720 for ash vampires a stranger killed |
| The Ministry of Truth, Vivec's guards, High Fane | last town | with a bounty of 5000: yes | **2804** (switch) |
| Clockwork City (Sotha Sil), Almalexia | its first hall, while TR_SothaSil is open | no | mended: 692, 1557, 2281; not played to the end |
| Mournhold: the plaza under attack, Velas Manor, the ministry, Flaccus' house | the same room | **yes** | **2805** |
| Mournhold's sewers and ruins | the last room of the city one was in | no | fine |
| Karrod, the duels at court | last room; he waits, and wants to fight again | no | mended: 1378, 2260 |
| Magas Volar | last town; the amulet leads in again | no | mended: 809 |
| Hircine's maze (Mortrag Glacier) | its first room, while BM_WildHunt is open; missing keys are given back | no | mended: 692, 814, 1557 |
| Castle Karstaag, with Krish | Fort Frostmoth; he comes again if he was killed | no | mended: 2211, 2212 |
| Fort Frostmoth under the wolves, the Skaal village | outside a door of the fort, where they may still stand | short | 2430, **2804** (switches) |
| Raven Rock, the fight of the two sides | Fort Frostmoth; the fight goes on for as long as somebody of the other side stands, one's own people may end it | no | fine by reading |
| The Arena and duels of quests | last town; the opponent waits | no | mended: 1378 |
| A duel two players agreed on | as any death, without the half bars | no | fine (1707) |
| Puzzle Canal, where one is meant to drown | healed in there, no respawn | no | mended: 886, 2283, 2320 |

## By way of dying

| How | What happens | Verdict |
|---|---|---|
| Drowned outdoors or in a flooded cave | in town; with no town known at the surface, or on dry ground in there | fine (485, OT3-534) |
| Fallen; from a teleport or a lost Levitate | in town | fine (312, 803) |
| Lava, steam, traps | only who stands in it is hurt; the return is elsewhere | fine ([trap-table.md](trap-table.md)) |
| A guard, bounty under 5000 | in town, and arrested there: pay, jail or resist | fine |
| A guard, bounty 5000 and more | outside a door in a town full of guards | **2804** (switch). The way out of it is to pay through the Thieves Guild |
| As a vampire, by day | in the sun | **2804** (switch) |
| As a werewolf | in town, still a wolf until morning | 2501 (switch) |
| An assassin or wolves near the town | beside them | 2430, **2804** (switches) |
| Wraithguard's price, Keening, Sunder | in town, hand empty | mended: 2261 |
| The Whitewalker, the Mantle of Woe, a vampire's Light of Day or Darksun Shield | in town, still in it | **2806** |
| Strength damaged to nothing | in town, whole, and too weak to walk with the load | as the original after such a fight. One can put things down, drink, or type `/stuck` (which moves, but cures nothing). See the question below |
| A friend's stray blow | cannot hurt a player outside a duel | fine; on a companion: 018 |
| In a talk, at a trader's, with a chest or a box open | the window closes, nothing is lost, no gold is taken | mended: 243, 804, 914 |
| In a trade with another player | the trade ends, both keep their things | mended: 370 |
| During a story movie | cannot happen any more | mended: 1306 |
| While the page loads, or on a line that is lost | the server has the death or does not; the wait goes on at the next login | mended: 722, 800, 1241 |
| While the server or the simulator restarts | the same; a death the simulator had not confirmed did not happen | fine |
| While a friend is teleported to the fallen, or the fallen presses Follow | refused while they lie there | mended: 802 |
| A friend's healing spell a moment too late | does nothing | mended: 2470 |
| A friend's healing spell in the moment the page repeats its report | raised, and dead again for a minute | **2808** |
| The page's report in the moment of the respawn | a second respawn, with full bars | **2807** |

## Errands with a clock

A death costs a minute and the way back. The colony report for Carnius Magius (CO_9) gives ten minutes or five hours of the game, whichever ends first; who dies
on the way may be late, and the errand ends as failed, as it would for anybody who is late. The original gives a loaded save for that; we do not. The story goes on.

## Caught in a loop of dying: all that is known

Drowned (485), beside the rats (OT3-981), Keening (2261), an assassin at the door (2430), a wolf in town (2501), a vampire by day and a wanted murderer (**2804**), Mournhold's rooms
(**2805**), the Whitewalker (**2806**). Nobody loses anything in any of them, and everybody at the keyboard can get out.

## Settled on 25 December

- `respawnInside` (2804), `respawnGraceSeconds = 30` (2430) and `wolfDeathEndsNight` (2501) go on together, once the four plays have passed: by day as a vampire, with a bounty of 5000,
  in Mournhold under attack, in the Whitewalker.
- Changed on 27 December: `respawnGraceSeconds` stays 5, and whoever fought the player when they died is done with them, without a time limit (`deathEndsAggro`, 2430).
- A damaged attribute stays damaged at the return, as in the original. Altars, potions and healers are part of the game.
