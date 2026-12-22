# 1160: reputation with a faction, earned before joining it, was forgotten at the next login

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`diffFactions`), `avatars.lua` (`applyAvatarDoc`),
  `server/src/server.ts` (`factionRankOf`).
- **What vanilla does:** `ModPCFacRep` works on any faction, also one the player is not in. The number waits for the
  day they join, and a save game keeps it.
- **What happened:** the client reported a faction only while the player had a rank in it. The server never heard of the
  rest, so a login, a reload or a reconnect with a new page brought the character back without it.
- **What the player sees:** after joining, one or two quests more to the first promotion than the game asks for. A
  penalty (Thieves Guild -10 for the code book) is gone in the same way.
- **Which lines:** Din, MV_MonsterDisease 60 (Imperial Legion +5); Sason, MV_CultistVictim (Redoran +5, +3, -5);
  Persius Mercius, FG_BeneranBounty 100 (Redoran +5); Avon Oran, FG_SuranBandits 100 (Hlaalu +5); Im-Kilaya and others,
  MV_RunawaySlave, MV_SlaveMule, MV_BountyHunter (Twin Lamps, -10 to +10); Severia Gratius, BM_MoonSugar (Legion);
  Eydis Fire-Eye, FG_Sottilde 100 (Thieves Guild -10). These are the lines of quests of no faction or another one; read
  from the three ESMs.
- **Who:** anybody who does such a quest first, joins later and logs in between. **Severity:** medium.
- **Evidence:** the hostile quest replay (`server/test/hostilereplay.test.ts`): 30 characters, 2363 quest steps with a
  reload, login, death, party change or restart between them, each compared with the same character undisturbed. This was
  the only difference that was not the replay's own. Not looked for in the live log.
- **Fix:** rank 0 is reported when there is a reputation, and once more when it is gone. The login gives the number back
  without a membership (the applier could do that already). The simulator's copy of the player skips rank 0, since the
  engine call there joins whatever it is given, and the bounty plugin's membership question answers "no".
- **Proof:** the `finding 1160` checks of the Lua runner (four failed before the fix) and `standing.test.ts` (the round
  trip; the server stored rank 0 before as well). Nothing has run in a browser.
- **Not covered:** what was forgotten before this ships cannot be told from the record, so it stays lost.
- **Needs:** an engine rebake, a peer rebuild and a server rebuild. OT3-2350.
