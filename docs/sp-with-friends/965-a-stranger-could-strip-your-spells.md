# 965: a stranger could end your spells in the air, or hold you to a crawl

**Where:** `server/src/core/combat.ts` (`spellHit`), `scripts/mp/combat.lua` (`landSpell`). Plane OT3-2243.

**What a player sees.** You fly over the Ashlands, or fight with a Shield up and a Golden Saint beside you. A player you do
not know casts Dispel at you: your spells end, you fall, the Saint is gone. Or they cast a one-point Levitate that lasts
minutes: you hang there and can hardly move.

**Who is affected:** everybody, with player fights off. The game has Dispel on touch and at range, two scrolls carry
one of 100 to 240 points, and a spellmaker makes any Levitate. Medium.

**Cause.** The game marks an effect harmful or not, and the check for player fights asks that. Neither Dispel nor Levitate is
marked, so both went the way of a heal. Until finding 960 a stranger's Levitate was taken off again after one frame, with
every heal and buff; a Dispel worked all along, since it does its work at once.

**Fix.** A Dispel or a Levitate from another player lands if you are in one party, or may fight each other (a duel, both
flagged, the Arena). The server reads the spell's own record, so calling it a heal does not help. A Dispel at somebody else's
summon or companion follows the same rule on the sim peer.

Everything else that only helps (heal, cure, restore, fortify, resist, shield, breathing, light and so on) still reaches a
stranger. Whether Water Walking and Jump should is a question for the maintainer (see the report on OT3-1063).

**Proof.** `server/test/friendlymatrix.test.ts`: every effect that can be cast at somebody, at a friend, a stranger and an
opponent, with the real player-fight rule (failed first at Levitate and Dispel, the other 100 effects were right). Lua
runner, "finding 965" (failed first). Found by reading; no scenario has run.

**Needs** a server rebuild, and a peer rebuild for the summons.
