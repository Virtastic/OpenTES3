# 986: a connection lost on the night of a dream ended Bloodmoon's werewolf quests

| | |
|---|---|
| Area | reconnects, reload, quests (Bloodmoon as a werewolf, any quest run by a global script) |
| Severity | high: rare, but the quest line is over for that character |
| Who | whoever loses the connection in the seconds around a stage that a running script writes |
| Ticket | OT3-2265 |

**Where.** `WereChangeScript` (Bloodmoon.esm); `openmw/files/data/scripts/mp/quests.lua` (`diffScriptVars`,
`MP_GlobalScriptsSync`, `applyStoredTail`, `reset`).

**What.** On the night of Hircine's first dream the script writes `BM_Ceremony2 10` and sets its own `dreamcount` to 1.
Only `dreamcount 1` leads on to the dream's end (stage 100), the bear hunt and the wild hunt. After a lost connection
the character could stand at stage 10 with `dreamcount 0`. No later night brings a quest dream again.

**How to reproduce.** Be a werewolf after the attack on the Skaal, pull the network cable shortly before 21:00, plug
it in again after the dream (or press reload).

**Root cause.** The stage is a one-shot: kept over a dead link and stored over a reload. The script's locals were
plain messages, and what went into the dead link was gone. At the rejoin the server's older locals were then written
over the script, also on a page where it had never stopped. The server never changes them by itself, so on such a page
they can only be older.

**Fix.** The locals that changed in the run that wrote a stage go out with the stage and are stored with it, and a
reloaded page gives them back to the script. On a rejoin of the same page a running script keeps its own locals, and
what the server missed is said again. A value never overtakes an older one that still waits.

**A second drop.** On a page that was reloaded and loses the link again before the server has confirmed the stored
locals, they must not go over the script once more. That is finding 679
([679](679-stored-script-locals-applied-twice.md), OT3-2282): a script's stored locals are taken once, at the moment
they are set on it, and those that still wait come with the next restore. Its checks in the Lua runner play this dream
night.

**Proof.** Lua runner, "finding 986": three checks failed before (dreamcount 0, nothing told, 0 after a reload) and pass
after. In a browser: s2036, passed on `65b8c54f`, 24 December.

Needs an engine rebake (client Lua). Characters who are already stuck this way: finding
[1551](1551-the-werewolf-who-lost-a-dream.md).
