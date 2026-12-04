# 183: Golena Sadri fights on the sim peer with one arrow (a client-class script arms its own actor)

- **Where:** retail `SadriFight` (Tribunal, on `golena sadri_a`, MS_Thief, Mournhold, Sadri Manor);
  `openmw/files/data/scripts/mp/objects.lua` `objects.applyInvDeltas` (returns on the system peer).
- **What:** SadriFight is client class (`player->GetParalysis`, `ForceGreeting`). It gives Golena 50
  `ebony arrow_sadri` whenever she has none, takes the bow and arrows away while the player is paralysed and
  gives them back after. A client's script AddItem on an NPC is a script effect that becomes the causer's
  phase inventory fact (finding 125's audit); the peer never lays inventory deltas over its actors. The NPC
  record carries 1 arrow, so the peer's Golena, the one that fights, shoots once and then closes in with the
  Mace of Slurring.
- **Reproduce:** MS_Thief to Golena Sadri's fight; she fires one paralysis arrow, then melee only. Single
  player: a 50-arrow archer, bow withdrawn only while the player is paralysed.
- **Who:** anyone on MS_Thief, alone or with friends. **Severity:** low (the fight is easier; the journal
  and the death result run on the clients as before).
- **Audit:** retail client-class scripts on actors with a bare AddItem: only SadriFight adds combat gear
  (the rest are rewards or loot: Eno Hlaalu, Giras, the vampire dust, Uryn Maren ...).
- **Status:** open, verdict only (OT3-1665). A fix splits the arming part off to the peer (a both-class or
  world-class helper for the top-up), keeping the greeting and OnDeath on the client. Not done this pass:
  one retail site, low severity.

Read, no defect (pass 128):
- **Great Bazaar / Mournhold merchant stock:** one shared shop by decision (DECISIONS-V2 restock section,
  72 h fixed-stock timer; levelled restock per finding 138). A friend's purchase lowers the other's stock by
  design.
- **MatchMaker (Marena Gilnith, MatchMakerTimer, MatchMakeFons/Goval/Sunel):** all client class; the
  `PositionCell` of the suitor and Marena is a per-character `moved` fact (relocate.ts), the clothes AddItem
  on Goval a phase fact. Per character as in single player.
- **Karrod duel (TR_Champion, karrod*):** client class, covered by s714.
