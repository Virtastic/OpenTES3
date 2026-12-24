# 630: the spriggans that die three times died once, or could not be killed at all

- **Where:** `server/src/core/worldstate.ts` `scriptEffect`, `server/src/phase/capture.ts` (no `resurrect` kind),
  `openmw/files/data/scripts/mp/actors.lua` `reviveLocal`.
- **Who:** everyone, alone too.
- **What:** some scripts stand their actor up again after a death and wait for the next one.
  - **Private deaths.** Raven Rock's spriggans (ColonySpriggan1 and 4: CO_10), the seed grove's five (treesprigScript: BM_Trees),
    the innocent of the Rite of the Wolf Giver (RitualTransform: `GetDeadCount > 1` writes BM_WolfGiver 120, the cure) and
    Karrod killed outright in his duel. The first death is the character's own `dead` fact, so the script's Resurrect was refused
    (`absent_in_phase`) and nothing took the fact back. She stayed dead at `deathvar` 1: CO_10 30 asks for 3 on all four
    spriggans, a grove spriggan's body cannot be opened before 3, and the cure never came. (Corrected with OT3-2531: the seeds of BM_Trees
    lie on the riekling, so that quest could be finished; CO_10 and the cure could not.)
  - **Shared deaths.** `BM_spriggan` (Solstheim's forest lists) and ColonySpriggan2 and 3 did rise, but every client zeroed the
    script's variables on each revive (OT3-833, meant for a death the server forgot). `deathvar` went back to 0 each time: she
    rose for ever and her body could never be opened.
- **Severity:** high.
- **Fix (OT3-1964):**
  - A Resurrect is a capture kind: it takes the character's `dead` fact back, for the friends beside them who share the death
    too. Only for refs the game's own scripts resurrect (`phase-refs.json` ops: nine in retail), so a made-up order raises nobody.
  - An actor the shared world shows as well rises as the character's own copy at once. The lines after it (BecomeWerewolf,
    ModHealth) must not land on the body everyone else sees.
  - The first death's late hide (8 s) is dropped, and the next life's orders are not repeats of the last one's: a second
    Resurrect within 10 s was a "duplicate".
  - The peer holds orders to a copy that is still being built until it stands, in order, for at most 10 s.
  - A revive that is a script's own says `script`, and the client keeps the script's variables.
- **Proof:** `server/test/bloodmoon-rises.test.ts` (three lives alone with a stranger beside, a friend sharing, the late hide, the
  made-up order) and the Lua runner's "finding 630" checks. The first case failed on the old server code. The browser half is
  proved in the Lua runner with a stubbed engine only.
- **Played:** s2172, PASS on the release head 36aaf16f6 (24 December, 16:05 UTC, script classes on, one player): each of Raven Rock's four rose twice by her own script and stayed down after
  the third death, `CO_10` went to 30 and 40. The seed grove is not played; s1465 plays the Rite.
- **Left alone:** Dandras Vules (`dandrasScript` resurrects him if one blow kills him before his greeting) is not in the ops
  table; his death already pays his contract (OT3-799).
