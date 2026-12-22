# 425: the attack held at a death swung by itself at the respawn

- **Where:** `avatar.lua` (use latch, `strike`), `player.lua` `uiModeOpen`, `creaturestats.cpp` `resurrect`.
- **What:** live 2026-12-17 and 18: `avatar use held Ns latch=true ... dead=true` once a second for the whole
  60 s death wait on 6 of 13 deaths (346 such lines in all). Each of those six respawns, and no other, was
  followed 1.4 to 1.7 s later by `avatar blow: strength=0 ... victim=none`: the body stood up staggered
  (`staggered=true hit=39`), wound up and struck.
- **What the player feels:** at the respawn point their body hits whoever stands in front of it (a guard or
  a townsperson: an assault nobody meant), and the old stagger keeps their controls for about a second.
  Nobody stood in reach in the six logged cases, so no assault was seen live.
- **Reproduce:** hold or click attack as the killing blow lands. **Who:** every melee death.
  **Severity:** medium.
- **Root cause:** three leftovers of one death. (1) The latch is kept while `mp.isKnockedDown` is true, which
  includes hit recovery, and a corpse's hit recovery never ends. (2) `CreatureStats::resurrect` did not clear
  the hit recovery, the knockdown or the held attack. (3) The death wait switches Fighting off, after which
  `playercontrols.lua` no longer writes `controls.use`, so the owner's use bit could stay set all minute.
- **Fix (OT3-1817):** a dead avatar drops the latch and the pending press, and a button still down is spent
  until it is released; a dead owner sends no use bit; `resurrect()` clears the three engine flags.
- **Proof:** Lua runner "finding 425" (the swing checks failed first: 99 of 100 dead frames, then a swing at
  the respawn). The C++ part is checked as source text and by the syntax gate only. Needs an engine rebake
  and a peer rebuild. No scenario has run.
