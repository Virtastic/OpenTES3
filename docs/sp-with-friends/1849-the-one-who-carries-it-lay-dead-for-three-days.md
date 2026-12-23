# 1849: the one who carries what your quest asks for lay dead for three days, without it

- **Where:** `server/src/core/content-table.ts` (`storyRelevant`, `thingAhead`), `server/src/server.ts` (`stillToKill`), `server/tools/quest-items.mjs`
  (`itemAsks`, a new part of `content-table.json`).
- **What happened:** an enemy who attacks on sight dies in the shared world. If a quest asks for his *death*, he stands again for everybody else after two
  game hours, and at once for whoever's quest needs it (findings 483, 1470). If a quest asks only for the *thing on him*, his death counted as that of any
  bandit: he lay there for everybody for 72 game hours, 2.4 hours of ours. The thing was paid to the killers and is not on the body.
- **Whom it hit:** the bow of Sul-Senipul (main quest, Urshilaku), Sunder on Dagoth Vemyn (main quest), Dahrk Mezalf's ring (Telvanni), the Staff of
  Magnus and the Warlock's Ring (Mages Guild), Adusamsi's ring and the Ring of the Wind (Imperial Cult), the Sanguine things of the Morag Tong, the keys of
  the slaves in the bandits' caves, two museum pieces.
- **How it was found:** `questevening1849.test.ts`: twenty strangers one after another, three minutes apart, where quests send them. Dahrk Mezalf stood for the
  first and lay there for all nineteen after them; fourteen of those were on his quest.
- **Who:** every player on these quests while others play. **Severity:** high: a quest stands still for up to 2.4 hours, and nothing says that waiting helps.
- **In the original** none of them comes back (no Respawn flag), and there is nobody else who could have been there before.
- **Since when:** always; the live build 8093645c has it (`world.storyRelevant` there asks for a phase ref, a story actor or a kill stage only).
- **Fix (OT3-3224):**
  - Who carries a quest's thing (`questCarriers`) belongs to a story: two game hours for the others; dead for good for those who killed him, with a body of
    their own to search, as every quest's enemy (findings 1470, 1720).
  - He stands up at once for somebody there who has not killed him, does not have the thing, and whose quest stands where the thing is asked for. The
    tables say where: a line with an Item filter that writes a stage, from the least stage at which it is said; or the thing's own script when it is taken.
  - Where no stage can be read (the Sanguine things are asked for behind a question; the slaves' keys belong to no journal) the four minutes hold.
- **A change to know of:** his killers do not meet him again after three days. His thing was theirs once only already (finding 1722's rule).
- **Deaths from before the update** keep their 72 game hours.
- **Proof:** `wantedrise1470.test.ts` ("finding 1849"), `questitems.test.ts` (the table), `questevening1849.test.ts` on the retail files. Not played.
- **Needs:** server and tables (peer image).

## Twenty strangers where a quest sends them (`questevening1849.test.ts`)

Three minutes apart, every fourth (the 3rd, 7th, ...) on none of the quests; real server, retail files, a stand-in for the simulator. 27 rooms.

| Whom or what | before, on the quest | with the mend, on the quest | on no quest |
|---|---|---|---|
| Dahrk Mezalf | the 1st only; 14 found him dead | everybody, after 6 s at most | the body; he stands again 4 minutes after the kill |
| Dandras Vules | every second one found him dead | everybody, after 2 s at most | the same |
| Sul-Senipul, Dreveni Hlaren (Staff of Magnus), Valbrandr | not run | everybody, after 2 s at most | the same |
| Dagoth Gares, the dead of Bloodskal Barrow | everybody | everybody | stand |
| Nerer Beneran, Faves Andas, the goblin chiefs and their trainers, Gedna Relvel | everybody, after 2 s at most | the same | the body; 4 minutes |
| The bodies of Anes Vendu and in Berandas | not run | all things on them for each of the twenty | the same |
| What lies about, chests, locks, traps, doors | whole for each | whole for each | whole for each |

Not judged: how a fight goes, what a script does by itself, and what a page draws.
