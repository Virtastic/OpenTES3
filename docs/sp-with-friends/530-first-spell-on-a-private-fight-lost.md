# 530: the first harmful spell on a townsperson or story NPC did nothing

- **Where:** `openmw/files/data/scripts/mp/combat.lua` (`MP_CombatSpellHit`, `forkGate`), on the sim peer.
- **What:** a harmful spell, scroll or enchanted item used on an actor that is not hostile by default starts a
  private fight (a fork): the shared NPC is left alone and the caster gets a copy. The spell was withheld on the
  shared NPC and then forgotten. The caster saw the hit and paid the magicka, scroll or charge, and the copy
  stood up at full health. A melee blow is not lost: its damage is the copy's starting health.
- **Reproduce:** cast Fire Bite on a peaceful NPC. Its health bar does not move. Cast again: now it does.
- **Who:** every mage, at the start of every fight with an NPC or creature that does not attack on sight. An
  opening scroll or strong spell was wasted. **Severity:** high.
- **Evidence:** live, 2026-12-21: health 50 at the first Fire Bite and still 50 at the second, 2.3 s later. All
  three spells that opened a private fight in 13 days of log were lost.
- **Root cause:** `forkGate` asked for the fork without the health or the token a blow sends. Nothing kept the
  spell, and nothing told the peer what the server had answered.
- **Fix (OT3-1897):** the peer holds the spell (at most 4 per caster and victim, for 10 s). It lands once on the
  copy, a quarter second after the copy's health is set. If the server says there is nothing to fork, it lands on
  the original, and that player's next spells do too for 60 s, as OT3-808 does for blows. A fork refused for the
  phase budget, or for want of a licence, still drops it.
- **Proof:** Lua runner, "finding 530": the real combat.lua and variants.lua together; five checks failed first.
  Peer rebuild needed. No scenario has run.
- **Left:** a peaceful NPC with an OnPCHitMe script and Fight 0 (25 retail records) may report the assault twice,
  once for the replayed first blow and once when the held spell lands. By reading only.
