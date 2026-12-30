# 2383: who loses the trader of my manor, and the other places that change for one character only

Checked for OT3-3415 by reading the game's scripts and the server. **One gap is open (OT3-3821), otherwise no fault found in what is listed here**; the one that was found is [2555](2555-the-next-stage-took-the-scaffold.md).

## The people of a stronghold

They are switched on by the owner's quest. Who strikes one of them down:

| who | what happens |
|---|---|
| the owner | a private fight; he is dead for the owner |
| a guest in the owner's party | their own game does not have him, so the blow is held back: a guest cannot kill the owner's people |
| a stranger | the same |
| a stranger with a manor of their own | he is dead for them only |

`server/test/houseservants2383.test.ts` says so for each, with the owner there and elsewhere, and before the killer's own game has said a word about him. One case came out otherwise in its first run and is still open (OT3-3821).

## The other places

| place | what switches it | verdict |
|---|---|---|
| The strongholds' buildings | each character's own `Stronghold` number | per character; the fall is 2555 |
| Fort Frostmoth | BM_Smugglers 93 | per character; the fall is 2555 |
| Khartag Point | the days since the sculptor was asked, kept per character ([1294](1294-hours-days-and-sleep-in-company.md)) | per character; the fall is 2555 |
| The Skaal village | the journal | per character; findings 638, 631, 1552, 1570, 2467 |
| Mournhold's square, the way to Bamz-Amschend | the day after TR_MazedBand 100, per character | per character; findings 1061 and 163. The ladder out sets one down beside the statue, also where it still stands |
| Mournhold's trees and fountain | the weather machine's number, per character | per character |
| The Clockwork City | its levers, per character | findings 119, 178, 1450, 1645, 2281 |
| Red Mountain, the Ghostgate, the storm | the end of the main quest | per character; findings 526, 1000, 144, 186 |
| Velas Manor's door | locked while he fights, opened by his death | per character; his script is the only one that locks it |

Heights were measured for finding 2381. None of these places was visited in a running game for this page.
