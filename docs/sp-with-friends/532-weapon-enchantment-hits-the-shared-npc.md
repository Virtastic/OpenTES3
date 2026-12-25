# 532: a weapon's strike enchantment hit the shared NPC, not the attacker's private copy

- **Where:** `openmw/apps/openmw/mwmechanics/spellcasting.cpp` (`CastSpell::cast(item)`), on the sim peer.
- **What:** a player's first blow on a peaceful NPC is withheld on the shared NPC and becomes damage on the
  attacker's private copy (a fork). The weapon's on-strike enchantment was not withheld. It burned, poisoned or
  drained the NPC everybody else sees and made it fight, and the copy never got it. The charge was spent.
- **Reproduce:** hit a peaceful NPC or creature once with an enchanted weapon (Cast When Strikes).
- **Who:** everyone with such a weapon (297 in the three retail files), at the start of each fight with an actor
  that does not attack on sight. Bystanders saw their NPC hurt and hostile for a moment. **Severity:** medium.
- **Evidence:** live, 2026-12-21: a poisoned blade opened a private fight with a scrib. The blow was withheld,
  and the shared scrib was then reset and healed 18 times in 0.9 s, which is the length of the poison.
- **Root cause:** the engine applies the strike while it resolves the hit. The scripts decide about the blow one
  step later, so they never saw the enchantment.
- **Fix (OT3-1904):** a strike by a player's body on a placed actor that is not hostile by default (Fight under
  80) is recorded instead of applied (`mwmp/strikehold.hpp`, `mp.takeHeldStrikes`). The next frame `combat.lua`
  treats it like the blow: on a fork it waits for the copy and lands there once (the queue of finding 530), on a
  spared actor it does nothing, and otherwise it lands on the original. Effects on the wielder and the charge are
  unchanged.
- **Proof:** Lua runner, "finding 532": three checks failed first. `server/test/strikehold.test.ts`: the rule,
  compiled on the host. That the engine calls the rule is checked in the source only. Peer rebuild needed. No
  scenario has run.
- **Left:**
  - A story actor that is hostile by default can also fork, and its first strike still lands on the shared one.
  - A held strike does not spread: 9 retail weapons have an area on their strike, and only the actor hit gets it.
  - An actor whose blow lands on the original takes the enchantment one frame later than before.
