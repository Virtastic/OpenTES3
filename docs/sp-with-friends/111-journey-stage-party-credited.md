# 111: Party credit handed a friend a stage whose line moves the writer elsewhere: Tribunal's Clockwork City trip was lost (OT3-1568)

- **Where:** `server/tools/scan-quests.mjs` (`teleportStages`, phase-quests.json `journey`),
  `server/src/phase/effectcheck.ts` (`journeyStages`), `server/src/core/quests.ts` (`creditParty`), `server/src/server.ts`.
- **What vanilla assumes:** one player, who is the one moved. Almalexia's "must be stopped" (offered only at
  TR_SothaSil == 10) runs `Journal TR_SothaSil 20` and `StartScript SothaSilTeleport` (`Player->PositionCell` into
  Sotha Sil, Outer Flooded Halls), the only way into the Clockwork City.
- **What happened with two:** A and B both at TR_SothaSil 10 in the High Chapel. A says "I am prepared to go" and is
  sent; party credit moved B to 20. B stayed in Mournhold, and Almalexia's offer is filtered on `== 10`, so **B could
  never reach the Clockwork City: Tribunal's main quest was blocked for B.** The same shape: TR_DBAttack 60 (Asciene
  Rane's MHTransportScript), BM_WolfGiver 30 (GlenmorilCaveTeleport), BM_WildHunt 15 (wildhuntStartScript) and 100
  (the Mortrag gate; harmless there, B could still use the gate, but B's own trip and the ending video come from it).
- **Who / severity:** high for the Tribunal case (a party doing the Tribunal main quest together); low for the rest.
- **Fix (unbaked: peer):** the scanner lists every stage each of whose writers (script or INFO result) runs
  `Player->PositionCell`/`Player->Position`, directly or through a StartScript chain (comments stripped; an NPC moved
  by `"x"->PositionCell` does not count), as `journey`; `creditParty` skips it and pays the helper reward. The friend
  makes the trip by their own conversation or gate. Retail: TR_SothaSil 20, TR_DBAttack 60, BM_WolfGiver 30,
  BM_WildHunt 15/20/25/100, BM_Ceremony2/BM_BearHunt2/BM_FrostGiant2 100 (most were already skipped as dreams or body).
- **Proof:** `server/test/questcredit.test.ts` "... moves the writer elsewhere to the friend (finding 111)": the parser
  (direct, StartScript, NPC moved, comment, mixed writers) and the credit; it fails on the old `quests.ts` ("the friend
  can still ask Almalexia to send them").
- **Endings checked (lead b):** C3_DestroyDagoth 20 (EndGame, peer-run) credited to a friend in the chamber: their own
  AzuraEnd enables for them at 20 and gives the movie, 50 and the ring; nothing teleports. TR_SothaSil 100/110: TribEnd
  is the friend's own Azura outside the temple; the Mazed Band's return works from 100. BM_WildHunt 92 (aspect death)
  credited: key_hircine3 is quest loot paid per character (questloot.ts), so the friend can take the gate. No strand.
- **Needs:** a peer (tier2) rebuild (phase tables + server).
