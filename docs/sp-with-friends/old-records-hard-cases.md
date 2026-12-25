# A data folder of the live build opened by this one, and back

The live build's own code (8093645c) wrote a folder; this build opened it, twice; the live build opened what was left (a rollback puts back the images only,
[OPS-RECOVERY](../OPS-RECOVERY.md) section 8), and this build once more. Each time everybody signed in, and two things were compared with a control, in which the live build opened its own folder: every
stored row, and every message each player was sent. Made-up characters on the server alone, with scripted pages, 2026-12-23; no live data. What the game's scripts do on a page is not in it.

| who, when the server stopped | first login here | second login here | back on the live build |
|---|---|---|---|
| dead, the wait for the respawn running | still dead, the rest of the wait, then up as on live | nothing | as before |
| in a private fight | the enemy stands at its place again, whole; as on live | nothing | as before |
| had just killed somebody in a private fight, somebody else still fighting | on live and at the first login the dead one stands again (live never wrote it down); a kill made here stays dead | nothing | a kill made here in a fight that was still going on stands again (`fell` is not read) |
| two with an open trade | both have all their things, the trade is over | nothing | as before |
| party of three, one of them signed out | the party, the leader and the offline member are there; private copies are shared as before | nothing | as before |
| the leader never comes back | the member and the others: the party stands as it was, with both away; nobody is made leader in their place, as on live | nothing | as before |
| wanted, a guard had just stopped them | the bounty; the guard asks again | nothing | as before |
| at a merchant | goods and purse as stored; the merchant is free | nothing | as before |
| took from a chest and laid something in; picked a plant | their own view of the chest, what others took stays theirs; the plant grows back on time | nothing | as before |
| stolen goods | the marks and the owner | nothing | as before |
| muted, banned, with time left | silent and refused, for the same time | the same | the same |
| a script's assassin beside a sleeper | gone, on both builds (the live build takes it away as it stops) | - | - |
| on the way with a guide | where they set out, the time not passed; as on live | nothing | as before |
| in a werewolf's hunt, a hunter standing (2125) | the live build took the hunter away and kept the count: counted anew, once | nothing; a hunter placed here still stands | taken away again as they sign out, or as anybody enters the place; the release then needs `after-rollback.mjs` ([2127](2127-rolled-back-and-released-again-the-hunt-stands-still.md)) |
| the world's own dead (a crab, a bandit, a levelled one) | up again at the same time | nothing | as before |

The same with resumed sessions instead of new logins, and with four days on the world's clock in between: the same results.

**What this build adds to every record at the first login:** `huntsSeen`, and nothing else in this folder.

**A second evening** played on the live build's folder by either build leaves the same rows, but for the things that are new on purpose: `fell` (a kill in a running fight), `lawTalk`,
the record id of a death, no death row left of a levelled creature that is gone, and a merchant whose goods were never heard of keeps their purse (1899).

**A server that was killed, not stopped:** a folder copied from the running live server nine seconds after the last of all this, without a stop, was opened by both builds: the same stored rows and the same messages, but for a dead levelled
crab the live build goes on showing (its engine is gone, and here such a body goes with it). What was done in the seconds before the kill is missing in both. A hunter who still stands then is counted (2125). The deploy says
after its stop whether the game was killed ([2128](2128-was-the-old-game-stopped-or-killed.md)).

**Killed in the middle of the first login's repair:** the repaired counts and the mark `huntsSeen` are one write of one row. The folder was copied from the running server 0, 20, 100, 400,
1500 and 6000 ms after such a login, and opened again: each time both were there, and nothing was repaired a second time.

**What it does not show, because it needs the game's scripts:** quests whose script had forgotten where it was. Those were looked for by playing every script of the game that writes the journal
with and without its memory (283 scripts, random lives). Found: [2124](2124-the-friends-stone-never-answered.md), [2126](2126-the-ristaag-after-a-login.md), beside those mended before (1410, 1457 to
1459, 1618, 1850). And by reading what counts enemies who were taken away: [2125](2125-hunters-that-were-taken-away-are-waited-for.md).

**Known and left:** a pack rat bought on the live build does not come back, nor what it carried: the live build took it away at the stop and kept no owner for its goods (findings 271, 903).
