# 964: a stranger's Command Creature took your summon or pack animal

**Where:** `scripts/mp/combat.lua` (`mindRefusal`, `landSpell`), on the sim peer. Plane OT3-2199.

**What a player sees.** Another player casts Command Creature at your Golden Saint or your pack animal and it walks off
after them until the spell ends. Frenzy, Calm, Demoralize and Rally from a stranger land on it as well: a Calm ends its
fight, and the enemy turns to you.

**Who is affected:** anybody with a summon, a commanded creature or a pack animal near a player who wants to be a
nuisance. Medium.

**Cause.** These effects are not marked harmful in the game's data, so the check for harmful magic (finding 962) does not
see them. The rule for mind spells asked who the creature is fighting, and since finding 881 whether the game placed it,
but never whose it is.

**Fix.** On a creature that stands on another player's side none of the five lands, unless the two may fight (a duel, both
flagged, the Arena). A party friend's Calm, Demoralize and Rally still land, as before; their Command and Frenzy do not.
Your own creatures obey you as before.

With it, the peer's log now says when a harmful spell or enchanted strike at somebody else's companion or summon arrived
and was withheld (`... withheld, another player's companion`). Finding 962's gate in the engine says nothing, so a run could
not tell "withheld" from "never arrived" (s1717).

**Proof.** Lua runner, "964": 4 of 7 checks failed first; "finding 962": 4 of 6 failed first. Found by reading; no scenario
has run it.

**Needs** a peer rebuild.
