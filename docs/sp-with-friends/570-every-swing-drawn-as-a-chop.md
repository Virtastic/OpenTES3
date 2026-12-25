# 570: every melee swing of a friend or an NPC was drawn as a chop

- **Where:** `player.lua` `poseFlags`, `actors.lua` `actorPose`, `puppet.lua` `showSwing`.
- **What:** on every screen but the attacker's own, a slash and a thrust were both played as a chop. A friend
  charging with a spear chopped with it, and every guard and bandit chopped with every blow.
- **Who:** everybody who sees anybody else fight. **Severity:** medium (looks only: the damage is right since
  finding 429).
- **Reproduce:** two players side by side. One holds the button while strafing (a slash) or running forward (a
  thrust). The other sees a chop.
- **Root cause:** the pose said "attacking" and nothing about which attack, so `showSwing` always played the
  chop section. Finding 429 gave the peer the kind through the input stream; watchers never see that stream.
- **Fix (OT3-1930):** bits 6-7 of the pose flags carry the kind while the attack bit is set (1 chop, 2 slash,
  3 thrust), the same code as the input. A player's kind is decided at the press and kept, as the engine does.
  For an NPC the peer reads what AiCombat chose (`mp.attackKind`). The watcher plays that section for the
  wind-up, the strike and the recovery. An engine that does not send the bits is drawn as a chop, as before.
- **Traffic:** no change. The bits were free in a byte that is always sent, and a held attack sends no extra
  pose (tested).
- **Proof:** Lua runner "finding 570": the real `puppet.lua`, the real pose sender and the real `actorPose`
  (9 checks failed first; controls: no press, no kind; a peer without the binding). Needs an engine rebake
  (Lua) and a peer rebuild (NPCs). No scenario has run.
- **Left:** the recovery is always the short one; the pose does not carry how hard the blow was.
