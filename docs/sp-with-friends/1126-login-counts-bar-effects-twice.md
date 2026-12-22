# 1126: a login under a Fortify or Drain of Health, Magicka or Fatigue counted its points twice

- **Where:** `server/src/persist/playerstore.ts` (the saved bars), `playerstate.ts` (`avatarStateBody`), `connection.ts` (the
  login record); `identity.lua` (`applyPhase2`), `avatar.lua`, `avatars.lua` (`carryBodyState`).
- **What:** the saved current of a bar has the points of the running effect in it. The login wrote it back and then the
  effect went on again (the resumed spell, the worn item, the simulator's own copy):
  - with a worn Fortify Health 50, a character hurt to 90 of 60+50 came back at 110: every login was a free heal;
  - under Drain Health 30, a character at 30 of 60 came back at 0, which is dead; under Drain Fatigue, knocked out;
  - the same for a body the simulator builds again (a new look, a simulator restart).
- **Reproduce:** wear an item with a constant Fortify Health (Mara's Skirt), get hurt, log in again. Or log
  out under a Drain Health of half your health.
- **Who:** anybody who logs in, reconnects or changes looks under such an effect. **Severity:** high for the Drain (a death at
  the login), medium for the Fortify. Not seen in the live log, which has no line for it.
- **Cause:** nobody said which points of a bar belong to an effect. Finding OT3-448 did it for attributes and skills only.
- **Fix (OT3-2285):** the simulator, and the owner's client while its own bars rule, says so per bar (`e`). The server keeps
  it with the bar and hands out the bar without those points (`settledBar`), by the rule of an effect's own end: never above
  the maximum, and a living character stays alive. The body that takes the bar puts on top what runs on it already.
- **Known rest:** where a Fortify was all that held a character up, the login leaves 1 health plus the Fortify.
- **Proof:** `server/test/barslogin1126.test.ts` (6 of its tests failed before; the seventh, over the wire with a simulator that
  joins again, was written after the fix) and the block "finding 1126" in `wasm-build/lua-tests/run.lua`. Engine rebake and
  peer/server rebuild. No scenario has run.
