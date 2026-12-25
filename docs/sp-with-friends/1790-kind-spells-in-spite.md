# 1790: a stranger's kind spells: a merchant invisible for everybody, an enemy healed against you

| | |
|---|---|
| Area | strangers, magic, merchants, quest persons, fights |
| Severity | high: one player with one made spell can take a person out of the game for everybody, for as long as they like |
| Who | everybody in the same place |
| Ticket | OT3-2924 |

**Where.** `openmw/files/data/scripts/mp/combat.lua` (`landSpell`), on the sim peer.

**What.** The rules about whom a player's spell may touch ask whether it is harmful, or whether it takes over a mind.
Invisibility, Chameleon, Levitate, Restore, Reflect, Shield, Resist and Fortify are neither, so nothing asked:

- Invisibility or Chameleon on a merchant or a quest person hid them on every screen, Levitate let them hang in the air.
  A made spell runs for up to 24 minutes and can be cast again;
- whoever stood by could heal and shield the enemy that somebody else was fighting;
- or give an enemy Reflect and more health before the others came.

**How to reproduce.** Two players without a party in a shop. One casts a made spell "Chameleon 100 on target" on the merchant.

**Fix.** `combat.kindRefusal`. On somebody everybody shares:

- Invisibility, Chameleon and Levitate do not land;
- while they fight a player, only that player and their party may restore or strengthen them;
- nobody strengthens an enemy who attacks on sight. Healing one that fights nobody else is as before.

Cures always land (quests ask for them), and so does everything on a private copy and on one's own or the party's companion.
A stranger can no longer hide somebody else's companion either. One retail script waits for a player to hide its owner
(Edras Oril, `MV_StrayedPilgrim`): he can still be hidden. All scripts of the three files were searched for others.

**Differs from the original on purpose.** There a player may hide any person. Here that person is everybody's.

**Proof.** Lua runner: six checks failed before the fix; all thirteen pass now.

**Needs.** Server image (the sim peer runs it); the same file is in the engine image, where it changes nothing. The live server
has the fault.
