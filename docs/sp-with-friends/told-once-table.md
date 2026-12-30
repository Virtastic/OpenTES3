# Told once: what is lost when nobody is there to hear it

Findings 436, 1474, 1560, 1850, 1884 and 1885 were one kind of fault: something is said once, and whoever is not there in that moment never hears it. This
table goes through the messages between page, server and simulator and says what puts each right. Read on 2026-12-23. **T** = a test cuts the line there; **R** = read
in the code only. Nothing here was played in the game.

The cuts: (1) the line dies before the message leaves, (2) after it left and before the server has it, (3) after the server has it and before the answer;
(4) the server starts again; (5) the simulator starts again. For the page, 1 and 2 are the same: a dead line is noticed after up to 12 seconds.

## What repairs most of it

| Repair | Covers | Cuts | Not |
|---|---|---|---|
| **Outbox** (`outbox.lua`, `net/outbox.ts`): numbered, kept until the server has it on disk, said again in order | quest steps, globals, topics, factions, crimes, items gained, chests, drops, locks, script orders, trades | 1, 2, 3, 4 | a page that is closed or reloaded: only what names no object of that page is stored (`DURABLE`) |
| **Said again as a state** at each join | attributes, skills, level, spells, pack, equipment, bars, effects, quick keys, map notes, stolen goods | 1, 2, 3, 4 | what happened in between; only the result counts |
| **The character's record**, sent at each join | journal, topics, globals, running scripts, marks on the map, kills, clock, open menus (436), things given (1381) | 3, 4 | |
| **The cell's state**, sent at each entry | things, chests, doors, the dead, who stands where, fights somebody watched (OT3-715), deaths that count for this player (1430) | 3, 4 | |
| **The cell's last picture**, given to the next simulator | places, bars, moods, walks of the shared NPCs (862), fights (1378) | 5 | walks of a character's own copy: 2001 |

## Page to server

| Message | Carries | If it is lost | What the player loses |
|---|---|---|---|
| everything that goes through the outbox | see above | said again (T: outbox tests, `everyplace1500`) | nothing; after a reload on the dead line, what was done to objects did not happen |
| `PartyTravel` | the leader has travelled | **was nothing**; finding 2000, now in the outbox and stored (T) | the friends' offer to follow |
| `ObjectTakeRequest`, a click | may I take this | the thing is not in the pack yet; a take heard and not answered is undone (915, 1559) (T) | nothing, click again |
| `ObjectTakeRequest`, `native` | I have taken this already (a window was open, an open book, a shelf) | **was nothing**; finding 2002, now in the outbox (T) | nothing; the thing was there twice |
| `RecordCreate` | something made: potion, enchanted item, spell | the pack waits for its number and asks again (913); a spell is in the difference of the books (556) (R) | nothing |
| `ClientVisibility` | this tab is hidden, or shows again | kept by the page and said again each second until the engine has it, and at each join (028, 2940) (T) | nothing; before, everybody near stood still until the next time the tab was hidden and shown |
| `PlayerDeath` | I am dead | said every 5 s while the body lies there (R) | nothing |
| `ScriptActivate`, `ScriptDefaultActivate`, `ObjectActivated`, `DoorState`, `DialogueLock`, `ServiceOpen`, `ContainerOpen` | a click, a door leaf, a talk | nothing; it ends with the session (R) | one click |
| `ScriptStart` | a script for the whole world | nothing. In the three masters only the scripts of the start-up are of that kind (counted over all scripts and lines) | nothing |
| `TradeApplied` | the swap is in my pack | the server stops waiting after 20 s (R) | nothing |
| `WorldWeatherScript` | the sky a script made for this player | nothing (R) | the look of the sky, until the next change of weather |
| `WorldMapTiles`, `WorldRegionChange` | the painted map, the region | said again (723) (R) | nothing |
| `StuckRequest`, chat, invitations | a word typed or pressed | nothing (R) | say it again |

## Server to page

| Message | Carries | If it is lost | What the player loses |
|---|---|---|---|
| journal, topics, `MapShown`, `WorldKillCount`, `TimeOffset`, `SelfSpells`, `SelfRaise`, `AdminGive`, `DialogueMenus` | something for the record | it is in the record first (R; 436, 1381 T) | nothing |
| a friend's quest step | party credit | findings 1560 and 1561: it waits for them; 1562: also over a restart (T) | was the step and every later one |
| `ForcedGreeting`, "not yours" | others fight this one | said again at each cell (OT3-715) | nothing |
| `ForcedGreeting`, "yours again" | that fight is over | **was nothing**, also after a restart of the server; finding 2003 (T, page only) | the NPC did not speak to them until a reload |
| `ActorOnDeath` | this death counts for you | said again (1430) (T) | nothing |
| `ActorOnMurder`, `ActorOnKnockout` | you murdered him, you knocked him out | nothing (R) | the four duels of House Redoran and Vivec that read a knockout go on by low health or by another knockout |
| `PartyFollowPrompt`, `PartyFollowGo` | the offer to follow, the ride | 806, 1884, 1885 (T) | nothing |
| `InviteAccepted` | go to your friend | nothing (R) | accept again |
| `PlayerResurrect` | stand up | the page says again that it is dead, the server stands it up (722) (R) | some seconds |
| `TradeApply` | the swap | the pack is set to the server's count at the join (R) | nothing |
| `ScriptOrderRefused`, `ObjectSpawnRefused`, `ContainerOpResult` | no | asked again with what is said again (1501) (T for chests) | nothing |
| `SelfSkillUse` | your blow landed | nothing (R) | one use of a skill |
| `ScriptMessage`, sounds, effects | a line on the screen | nothing (R) | the line |

## Server to simulator, simulator to server

Both run on one machine. Something is lost here only when the simulator goes down, or before it is up.

| Message | Carries | If it is lost | What the player loses |
|---|---|---|---|
| `ScriptOrder`, a walk of a character's own copy | a quest sends somebody somewhere | **was nothing**; finding 2001: the next simulator is told, once (T) | the script waited for good |
| `ScriptOrder` while no simulator is up | any order of a script | **was dropped**; finding 2001: kept for 5 minutes (T) | the same |
| an order for a place still loading | the same | finding 1474 for copies, 2001 for the rest (T) | the same |
| all of these over a restart of the server | | finding 1476 (another commit) | |
| `ActorAI`: follow, fight, wait | companions, quest fights, talks | claimed again (862, 863, 866, 1378) (T) | nothing |
| `QuestSpawn` | a quest's own creature | asked again (889) (T) | nothing |
| `ActorDeath`, `PeerMurder`, `PeerKnockout`, `ActorFought` | what happened in a fight | nothing: the fight stands where the last picture had it, up to 5 s earlier (R) | the last blows |
| `AvatarRestore`, `AvatarResurrect`, `FollowersRest` | the bars of the player's body, a companion's rest | the body is made new from the record; the companion's rest is lost (R) | a companion's healing of one night |
| `CrimeCleared` | the fine is paid | **was nothing** while no simulator was up; finding 2004: the fights that wait for the next one are over (T) | a witness fought on, and no fine ended it |

## Left open

- **Reloaded on a dead line:** what was done to things in those seconds did not happen, on both sides. The quest steps are kept.
- **Taken from an open window, heard, and the page reloaded in that instant** before the next message: gone from the world and in no pack (finding 2002).
- **The server killed outright** forgets what waits in memory only: the last trip (2000), the steps kept for a friend (1560). A stop in order writes 1562's file.
- **A server that was started again** knows of no fight any more: a bystander can get the greeting of a fight they only watched (finding 2003, OT3-3268).
- **A fine paid to a simulator that has just died** and is still thought to be up: the fight is told to the next one (finding 2004).
