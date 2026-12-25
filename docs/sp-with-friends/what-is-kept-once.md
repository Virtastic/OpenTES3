# What the original keeps once, because one player stood still behind a box

Written 2026-12-23. In the original there is one player, and the world waits while a window is open. So many things exist once: one answer, one dark screen,
one hand on the controls. Online the world goes on (OT3-483), and the player can be killed, moved or cut off in the middle.
**How far it is proven:** the scripts were counted over the three ESMs and read; the engine and the page were read to the end of each path. Nothing here was played.
A local script runs only while its place is loaded; a global script, and the script of a carried thing, always runs.

| Kept once | Scripts (and dialogue results) | Killed, moved, cut off or interrupted in between | A reload | Result |
|---|---|---|---|---|
| The controls: `DisablePlayerControls` | 15: 3 of creation, 2 that never run, 7 of a place, 3 that go along with the player | killed: 695. A friend's stage: 696. **Moved away: they stayed off** | cures it | **2143, fixed** |
| The one talk: `ForceGreeting` | 98 (27); 55 do not look for an open window | **over another talk or a trade: its results were dropped, the trade came back with no owner**. Over the map or the journal: nothing is lost | the talk's results stay lost | **2142, fixed**. An arrest: 563, 1305 |
| the same, to a dead player | the same | the talk opens and is closed at once. The script takes it as said. The person can be spoken to by hand, and their greeting is chosen by the journal, so the quest goes on. Not for a werewolf in Hircine's hunt, whom nobody lets speak: two hunters there speak up once | not checked | not changed: it needs a death within a second or two of the first meeting |
| The answer to a question | 48 | killed or moved with it open | cures it | 2111, fixed |
| The open menu of a talk | in the results | closed from outside | – | 436, 885, 914, fixed before |
| The dark screen: `FadeOut` | 7, each with its `FadeIn`; 2 of a place (`mastriusScript`, `puzzleCanal`), 2 never run | Mastrius asks for both in one frame. The canal waits a second. Any move to another place, and any respawn, lights the screen again (`Scene::changeToInteriorCell`, `changeToExteriorCell`) | cures it | no fault |
| the same, by the engine: rest, jail, training, travel | – | connection lost: 555. Killed in a rest: the rest sees it in its next step and ends. Killed in the two seconds of a jail term: the world stays dark behind "You have died" until the respawn, and the term is not served | – | not changed: nothing of the player's is lost |
| Sleep: `GetPCSleep`, `WakeUpPC` | 11, 8 | the flag is the rest window itself and ends with it. The sleeper's dream or attack is their own: 108, 120, 166, 167, 2119 | – | no fault |
| `OnActivate` | 261 | the flag stays on the thing until its script reads it, also over the player's absence | – | no fault found on the page |
| `OnMurder`, `OnKnockout` | 5, 5 | the server gives each to the one who did it, once (OT3-451, OT3-584) | – | no fault |
| `OnPCEquip` | 30; 10 set it back themselves | a login puts everything on again: 594, 981 | – | no fault left |
| `OnPCAdd`, `OnPCDrop`, `PCSkipEquip` | 3, 0, 5 | two of the first belong to creation, the third (the Bloodskal sword) has a flag of its own, which is filed | – | no fault |
| `CellChanged` | 201 | 175, 729, 1415 | – | mended before |
| `Say`, `SayDone` | 24 | a speaker who is out of the place counts as done, so the speech goes on at the return. 698, 1391, 1458, 1618, 1850 | – | no fault left |
| The AI's "done" (`GetAIPackageDone`) | 35 | 142, 145, 703, 727, 1475, 1603 | – | mended before |
| Timers (`GetSecondsPassed`) | 170 | a script of a place waits while the player is away, as in the original. 097, 126, 187, 466, 1033, 1508 | – | no fault left |
| Global scripts: `StartScript`, `StopScript` | 29 (193), 125 (2) | a stage kept and its script lost: 1156. 131, 188 | – | mended before |
| `DisableTeleporting`, `DisableLevitation` | 3, 2 | Dagoth Ur's script forbids it once and leaves it off. `tribunalmain` runs always and sets it right in every frame; Bloodmoon's does so at each change of place | cures it | no fault |
| `ToggleMenus` | 0 | – | – | – |
