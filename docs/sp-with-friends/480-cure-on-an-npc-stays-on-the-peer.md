# 480: a cure cast at an NPC or a creature never reached the caster's own copy, so the kwama queen quests could not end

- **Where:** `openmw/apps/openmw/mwmechanics/spelleffects.cpp`, the puppet seam (`MULTIPLAYER, THE WHOLE SEAM`).
- **What:** a player's Cure Blight Disease or Cure Common Disease on an NPC's or a creature's puppet was forwarded to
  the sim peer, and the seam returned before the desktop path's `purgePermanent`. The peer's copy was cured. The
  caster's own copy kept the disease, because an actor's spell book is never sent back from the holder.
  The scripts that wait for such a cure read the player's journal, so they are client class: they run on the caster's
  engine and poll `GetBlightDisease` there. They never saw the cure.
- **Reproduce:** take HT_MineCure to 20, cast `cure_blight_target` at `kwama queen_mudan`: stage 70 never comes.
- **Who:** everyone, alone or with friends.
  - HT_MineCure 70 (`kwama queen_mudan`). Aryon's next tasks (HT_WizardSpells) need HT_MineCure 100, so his line stopped here.
  - HH_Stronghold 140 (`kwama queen_shurdan`).
  - IL_GnisisBlight 50 (`kwama queen_gnisis`); killing that queen (200) still worked.
- **Not affected:** the cures given in dialogue (`bulfim_gra_shugarz`, `lette`, `assantushansar`, `fedris tharen`,
  `hisin deep-raed`). Their results run `RemoveSpell` on the speaker's engine-local copy.
- **Severity:** high.
- **Fix:** the caster's own cure also takes the disease off the caster's own copy, once per effect instance
  (`MWMP::curesOwnCopy`). Other characters' copies keep it, so a stranger's cure neither finishes nor blocks anyone's
  quest: each character casts their own. A friend's puppet is left alone (finding 260 reports that cure).
- **Proof:** `server/test/puppet-cure.test.ts` (2 fail before, pass after; a static check of the seam plus the
  predicate), syn-hooks with g++ and clang. **Not played yet:** scenario s1751 is unrun. Needs an engine rebake.
- **Ticket:** OT3-1852.
- **Same cause, not fixed here:** scripts that read `GetEffect` on another actor's puppet (`giantscript` and
  `karstaagtrollscript`: fire damage; `colonyfalco`: poison and blind). Read only, not tested; Bloodmoon is another audit's.
