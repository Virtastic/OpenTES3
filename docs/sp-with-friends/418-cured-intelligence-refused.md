# 418: curing a sapped Intelligence at an altar gave the avatar nothing

- **Where:** `server/src/core/playerstate.ts`, the restore budget in the client's bar claim (handleStatsDynamic).
- **What:** live 2026-12-17 02:19 UTC, Balmora Temple altar: `state.implausible_gain restore_budget_mp`, gained 258 of a
  budget of 240. The player used the altar again 7 s later and got the same refusal.
- **Reproduce:** have Intelligence damaged so the magicka maximum falls (260 to 60), with little magicka left. Restore the
  attribute at a Temple altar, or with a potion strong enough to do it at once.
- **Who:** casters with a high Intelligence. **Severity:** medium (the server's record and the avatar keep the small
  maximum until a later, smaller claim; an honest player collects refusals).
- **Root cause:** the engine recomputes the maximum and fills the bar in proportion, so the claim carries both. The new
  maximum was accepted (up to 5 x the stored Intelligence), but the budget was still 4 x the OLD maximum. Over budget, the
  whole claim was dropped, new maximum included.
- **Fix (OT3-1880):** the budget is counted from the maximum the claim is allowed: the accepted new one, or the peer's own
  fortified maximum. The client's word alone never raises it. Four full bars in 10 s is still the limit.
- **Proof:** `avatarstats.test.ts` "finding 418" (failed first: no AvatarRestore). It also checks that the refill limit
  still ends. Needs a server image rebuild. Not run in the game.
