# 110: Party credit handed a friend a stage written only behind the writer's own vampirism or lycanthropy (OT3-1567)

- **Where:** `server/tools/scan-quests.mjs` (`bodyGatedWrites`, `bodyStateStages`, phase-quests.json `body`),
  `server/src/phase/effectcheck.ts` (`bodyStages`), `server/src/core/quests.ts` (`creditParty`), `server/src/server.ts`.
- **What vanilla assumes:** one player, whose PCWerewolf/PCVampire is the world's. Lycanthropycure writes
  BM_Lycanthropycure 20 only after `if ( PCWerewolf != 1 ) return`, and cures the reader in the same run; vampireMolag
  writes MS_VampireCure 30/50 only inside `if ( PCVampire != 0 )`.
- **What happened with two:** two werewolf friends on BM_Lycanthropycure 10. A reads the scroll and is cured; party
  credit moves B to 20. B's own scroll runs only below 20, and PCWerewolf is a per-character global that credit never
  touches, so **B stays a werewolf for good**. The same for Molag Bal's vampire cure, the werewolf dream stages
  (BM_Ceremony2/BM_BearHunt2/BM_FrostGiant2 10/100, BM_WildHunt 25), BM_SkaalAttack 95/105 and the VA_* clan stages.
- **Who / severity:** medium: only parties of fellow werewolves or vampires, but the cure is lost for good.
- **Fix (unbaked: peer):** a gate-aware parse of each write site: an enclosing arm testing the body state, an earlier
  arm of the chain testing the ordinary state (`if PCVampire == 0 ... else Journal`), or an early `if ( <ordinary> )
  return endif`; for INFO writers also the PCVampire/PCWerewolf global filters and the PC Vampire function (60;
  function 72 tests the speaker). A stage every write of which is gated goes in `body`; `creditParty` skips it and
  pays the helper reward. Race tests are not body state (DA_Malacath 10 is not listed), nor is the ordinary state
  (BM_SkaalAttack 100). Retail: 46 stages in 19 quests.
- **Proof:** `server/test/questcredit.test.ts` "... vampirism or lycanthropy (finding 110)": parser cases (early
  return, enclosing arm, else after the ordinary state, mixed gated/ungated writes, INFO filters, race) and the credit;
  it fails on the old `quests.ts` ("the friend keeps their own cure to come").
- **Needs:** a peer (tier2) rebuild (phase tables + server).
