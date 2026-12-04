# 143: a quest escort copy attacked on the road was left at rest mid-road (the dismissal echo)

- **Where:** `server/src/core/worldstate.ts` `variantFollowClaim`, `noteVariantFight`;
  `server/src/phase/variants.ts` (`Variant.foe`). OT3-1614.
- **What:** finding 142 on an escort COPY (escort.ts: a phase-relevant NPC ordered to AiEscort by a
  quest script or dialogue forks for the character). When the copy got into a fight, the escort
  ended for good where the copy stood: an at-rest `moved` fact, so the NPC stayed in the middle of
  the road for that character until talked to again.
- **How to reproduce:** start a variant escort, lead it past a hostile creature. Server log:
  `actor.variant_follow_end ... ended: true` during the fight.
- **Who:** every character on a forked escort that meets anything hostile.
- **Severity:** high.
- **Root cause:** two echoes, both from reading the ACTIVE package (finding 142). The peer's copy
  reported `follow = nil` (relayed to the phase's puppets, which removed their Escort), and the
  escorting client's own puppet, carrying the mirrored Combat package from MP_ActorAI, read Combat
  as active. Either way the escorting client (`claimedFollow` set) sent `ActorAI` with no follow.
  The server routed it to the copy (`variantRouteFor`) and `variantFollowClaim` ended the escort
  with no further check (`onEscortOrderEnd` -> `orderOnEscorted`).
- **Fix:** the copy's foe (a player id from ActorAI `combat`) is kept beside `fighting`. A
  dismissal while the copy fights someone other than the claimant is ignored
  (`actor.variant_follow_end_in_fight`). Nobody can talk to an NPC in a fight and an escort cannot
  complete under AiCombat, so the only real end mid-fight is the copy turning on its leader, which
  still ends it. Server-only, so it also covers clients and peers baked before 142's Lua fix.
- **Proof:** `worldstate.test.ts` "finding 143" fails on the old code (the wolf echo ended the
  escort); worldstate + escort + variant suites 82/0. Harness: s1562 (unrun).
