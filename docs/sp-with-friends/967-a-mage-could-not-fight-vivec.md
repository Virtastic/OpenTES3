# 967: a mage could not fight Vivec

**Where:** `scripts/mp/combat.lua` (`hitOrFork`, before: `MP_CombatSpellHit`). Plane OT3-2260.

**What a player sees.** You may kill anybody, at a price: a blow at Vivec, Fargoth, Caius Cosades or Yagrum Bagarn opens the
fight in your own world (OT3-644). A spell at them does nothing. If you open the fight with a sword, spells do nothing to
your own copy either, so a mage or a player with scrolls cannot win it. The magicka and the scroll are spent.

**Who is affected:** whoever attacks one of the 22 protected story characters with magic and without a quest that asks
for it. The main quest's back path (kill Vivec, bring his Wraithguard to Yagrum) is one such fight. In 216 hours of live
play nobody was refused. Medium.

**Cause.** Two rules for one question. OT3-644 made the fork rule let everybody fight a story character in their own world,
by blow or by spell. But a spell first passed an older check, by name, that asks for a quest licence, and it was refused
there: on the original, so nothing forked, and on the copy, which has the same name.

**Fix.** When the server says such fights are open (the default), the fork rule alone decides, as for a blow. With
`[phases] storyUnlicensedFork = false` the old check stays. Orders from a player's own scripts still need the licence.

**Proof.** Lua runner, "finding 967" (three checks failed first). s660 kills Vivec with blows only. No scenario has run.

**Needs** a peer rebuild.
