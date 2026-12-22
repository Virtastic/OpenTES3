# 978: a spell that heals and harms did nothing for a friend

**Where:** `openmw/files/data/scripts/mp/combat.lua` (`onPuppetSpellHit`), `global.lua` (`mayHurt`). Plane OT3-2398.

**What a player sees.** You cast a spell that heals and burns (a made spell, or a mixed enchantment) at a friend. Neither happens: no
damage, which is right, and no healing, which is wrong.

**Who is affected:** everybody who makes such a spell and uses it on another player outside a duel. Medium.

**Cause.** An older fix keeps the helpful half of such a spell when players may not fight each other. It applied only with
duels switched off. Duels are on by default and on the live server, so the whole spell went out as harm, and the server refused it whole.

**Fix.** Since finding 977 a player's game knows whom that player may hurt. Anybody else gets the helpful half of the spell. The
opponent in a duel gets all of it. A spell that only harms still goes to the server to be judged.

**Proof.** Lua runner, "finding 978": the friend's case failed first (two effects sent as harm). No scenario has run.

**Needs** an engine rebake, with the server rebuild of finding 977: an older server does not say who may be hurt, and then the opponent
in a duel would get only the heal.
