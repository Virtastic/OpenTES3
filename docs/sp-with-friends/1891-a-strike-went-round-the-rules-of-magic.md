# 1891: an enchantment that casts when it strikes went round the rules on whom a spell may touch

- **Where:** `openmw/files/data/scripts/mp/combat.lua` `landSpell`, on the sim peer.
- **What:** a player's spell on somebody everybody shares passes three rules first: Command and Frenzy Humanoid never land (169), a mind
  effect does not take over somebody who fights another player nor a peaceful creature of the world (881, 964), and nobody hides,
  lifts or strengthens them (1790). A weapon that casts when it strikes was let through before any of them was asked: a made blade with
  Levitate, Invisibility or Command on strike did all of it. In the game's own files: Clutterbane, the bipolar blade and three others
  with Frenzy, Calm, Demoralize or Rally on strike.
- **When it shows:** the strike lands on the one everybody shares when no private fight opens: a companion or an escort of the striker's
  party, somebody the blast alone reaches, a fight that was refused a copy.
- **Who:** whoever stands there. **Severity:** low to medium (it takes a made weapon to do harm on purpose).
- **Fix (OT3-2973):** the strike asks the same rules. A private copy takes it whole, as it does from the second blow on, which the engine
  lands itself.
- **Left as it is:** an enemy that attacks on sight takes the strike in the engine, in the blow's own frame (finding 532), so no script is
  asked: Calm on strike still ends the fight of an enemy who fights somebody else. A blow at that enemy is allowed as well.
- **Proof:** Lua runner, three "finding 1891" checks, the first failed before. Not played.
- **Needs:** server image (the sim peer runs it). The live build 8093645c has the fault.
