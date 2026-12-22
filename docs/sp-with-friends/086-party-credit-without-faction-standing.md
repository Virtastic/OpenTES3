# 086: Party credit closed a faction quest for a member without the guild's reputation or rank

- **Where:** `server/src/core/quests.ts` (`creditParty`, `creditStanding`), `server/tools/scan-quests.mjs`
  (`parseScript` `standing`, phase-quests.json `standing`), `server/src/phase/effectcheck.ts` (`stageStanding`),
  `server/src/server.ts`.
- **What vanilla assumes:** the player who finishes a guild quest hears the turn-in dialogue, whose result runs
  `Journal FG_SilenceMagistrate 100` and `ModPCFacRep 10 "Fighters Guild"` (or `PCRaiseRank`, as Caius does for
  the Blades at A1_4_MuzgobInformant 25/30) in the same block.
- **What happened in multiplayer:** party credit (OT3-90) copies the stage into a co-present member's journal,
  but faction standing is per character and client-declared, so the ModPCFacRep/PCRaiseRank ran only on the
  talker's engine. The member's journal now says the quest is done, so the giver never offers the turn-in again:
  the reputation (what guild promotions need) or rank was lost for good. The retail scan finds 379 stages: 355
  give reputation (all twelve joinable factions), 24 raise a rank.
- **Scope decided here:** reputation and rank only. Items and gold stay out (helper gold covers them; a replayed
  AddItem is a duplication path, OT3-278); ModDisposition is the speaker's towards the talker; ModReputation,
  AddSpell rewards (Morag Tong sanguine items) are tied to the item handed in. Not carried.
- **How to reproduce:** two Fighters Guild members in a party, both on FG_SilenceMagistrate; A turns it in
  (stage 100, +10 rep). B's journal is at 100, B's Fighters Guild reputation unchanged, no way to get it.
- **Severity:** medium (guild progression silently behind for every quest done together).
- **Fix (unbaked; OT3-1531):** the scanner lists, per stage, the ModPCFacRep and PCRaiseRank in the stage's own
  Journal block (no faction argument = the speaker's faction). Every writer of the stage counts: the reputation is
  the least any writer gives, a rank is raised only when every writer raises it. creditParty then raises the
  member's stored standing, only in a faction where they are a member and not expelled, a rank never past the
  faction's last, and sends `FactionUpdate` (the client's existing `MP_FactionUpdate` applier, which caches it so
  nothing echoes back).
- **Proof:** `server/test/questcredit.test.ts` "party credit hands on the faction standing..." (fails on the old
  code); the retail scan gives `fg_silencemagistrate.standing = {"100": {"rep": {"fighters guild": 10}}}`.
- **Needs:** a peer (tier2) rebuild (tables rebuilt at image build). No engine rebake.
