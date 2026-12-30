# 2502: a strike with a cast-on-strike weapon that was recharging cost no charge now and then

- **Where:** `server/src/core/playerstate.ts` (`stampItemStates`, `handleAvatarItemStatesBatch`), `openmw/files/data/scripts/mp/reconcile.lua` (`itemStatesToApply`).
- **What:** a weapon that is not full recharges on the page, so its figure changes and the page declares it every two seconds. Each time it counted as the owner's own change, and the
  character's body in the simulator took the figure over. If that came between a strike and the body's next report, the strike had cost nothing.
- **Who:** anybody with such a weapon. It favours the player, nothing is lost. **Severity:** low. Seen in a probe on a running server with a played simulator, not in a game (OT3-2906).
- **How to reproduce:** `recharge2502.test.ts`.
- **Fix, server:** a charge that rose by no more than the game's own recharge explains (a twentieth of a point a second, half as much again for uneven lines), with nothing else changed and
  no rest since, is nobody's change: the body recharges as well. A soul gem, a cast, a repair, a rest and a weapon that is full again are told to it as before.
- **What this could have cost:** the two copies were set equal every two seconds and now are not. A body that runs slower would drift until it read as a strike, one that runs on while the
  page stands still would hide one. From a fifth of a point behind or half a point ahead it is told the record's figure.
- **The simulator stood still, or ran slowly, for ten seconds or more:** the body was more than half a point behind then, which read as a strike, and the weapon lost what it had
  recharged. A body whose own figure has not fallen since its last report has struck nothing: it is told the record's figure.
- **Left:** a strike in the very moment of such a correction, or as the weapon gets full, is still free.
- **Proof:** `recharge2502.test.ts` (a fight, a rest, a slow and a fast body, on a real server). Not run yet. **Not played.**
- **Needs:** a server rebuild. No engine rebake.
