# 976: in a duel between two worlds the companion could not fight

**Where:** `scripts/mp/actors.lua` (`tagDuelCompanions`), `scripts/mp/global.lua`. Plane OT3-2381.

**What a player sees.** Your quest companion stands only in your version of the place, because your quest brought them there.
You duel somebody whose quests are elsewhere. The companion's blows go through the opponent, and the opponent's through them.

**Who is affected:** duellists with such a companion. Low.

**Cause.** Finding 970 gave the two players one shared key while they may fight. The companion carries the key of its leader's
version alone.

**Fix.** The simulator gives that key to the tagged companions of whoever may fight another player, looks again every second, and
takes it off when the duel ends or the companion leaves. The key is not used to decide who sees them.

**Proof.** Lua runner, "finding 976" (four checks failed first). No scenario has run.

**Needs** a peer rebuild.
