# 426: a respawn refilled only health on the peer

- **Where:** `avatars.lua` `downedRevive`, `avatar.lua` `mpAvatarDowned`.
- **What:** live 2026-12-17 and 18, about a second after `respawn.sent` (`weakened: false`): `hp=45
  fatigue=11/160`, `10/160`, `9/160`, `68/160`, `107/160` and `103/150`. That is the fatigue at the death plus
  a second of regeneration, on all six respawns the log shows a body line for. Magicka takes the same path;
  the log does not print it.
- **What the player feels:** the bars fill at the respawn and drop back within half a second. They stand up
  exhausted (low hit chance, easily knocked down), and a mage has the magicka they died with. A *weakened*
  respawn, the penalty for dying twice, gave half of each bar and so could leave them better off.
- **Reproduce:** die tired, wait out the respawn. **Who:** every respawn. **Severity:** medium.
- **Root cause:** `PlayerResurrect` says `restoreHp` and the client fills every bar. On the peer the engine's
  resurrect refills health only, and `downedRevive` sent the body nothing for an ordinary respawn (a runner
  check asserted "the resurrect's full refill stands"). The next bar report overwrote the owner's bars.
- **Fix (OT3-1818):** an ordinary respawn tells the body to fill health, magicka and fatigue, and holds the
  bar report for 0.3 s as the weakened one does.
- **Proof:** Lua runner "finding 426" (failed first at 45/2/7, now 45/60/160; the weakened, revive and
  refused-death controls are unchanged). Needs a peer rebuild (peer Lua). No scenario has run.
