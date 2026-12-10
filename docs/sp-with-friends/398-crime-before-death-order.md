# 398: a writ murder's bounty reached the killer after the victim's OnDeath

- **Where:** sim peer frame order (`openmw/files/data/scripts/mp/global.lua` onUpdate, `avatars.lua`).
- **What:** the peer drained an avatar's crimes (`mp.takeCrimes` -> `PlayerCrime`) in
  `avatarArrestTick`, after `actors.tick` had sent the victim's `ActorDeath` in the same frame. The
  killer's client could run the OnDeath it grants before it applied the murder bounty, so a
  script reading `GetPCCrimeLevel` there saw the pre-murder value (Morag Tong writs: the 80 "seen"
  vs 90 "unseen" text).
- **Reproduce:** kill a writ target with a friend's party online; the order is per frame on the peer.
- **Who:** any player who murders on the peer (every NPC kill runs there). **Severity:** low.
- **Root cause:** send order inside one peer frame; the server relays both events synchronously.
- **Fix (OT3-1786):** new `avatarCrimeTick` drains crimes before `actors.tick` (after the OT3-451
  `avatarMurderTick`); the arrest tick handles only arrests.
- **Proof:** Lua runner source-order checks (failed first, pass now). Needs an engine rebake and a
  peer image rebuild before a harness verdict.
- **Scenario:** s1704 (unrun): A kills Toris Saren in sight of a manor NPC; the bounty rises and MT_WritSaren reads 80, never 90.
