# 1462: A companion could be switched off when you left a cell: he stood still and no blow reached him

**Where:** the sim peer's Lua, `openmw/files/data/scripts/mp/actors.lua` (`MP_ActorAuthorityRevoke`, the loop over a held cell).

**What the player sees:** you leave a house, a cave or an empty stretch of land with somebody who follows or escorts you. He arrives
with you and then stands there. He takes no step, he does not help in a fight, and nothing you do to him hurts him. If the quest wants
him dead or at some place, it stops. Going back into the cell you left frees him.

**Seen:** the solo row `co_9a` of 2026-12-23 (script classes off), Hroldar the Strange. An escort was active and his leader stood 72 to
132 units away, but he took no step. Twelve blows arrived on the peer at 40 of 40 health and none was applied. The cause below explains both. It was
not read in that row's log: the row keeps 40 lines, and neither the revoke nor the attach is among them.

**Root cause:** the server takes a cell from the peer the moment the last player's body leaves it. The peer then turns the actors of
that cell into puppets: AI off, every blow cancelled without a word. A companion crosses with the leader's body a frame or more
later (finding 068), so he was turned into one too. The next grant frees only the actors filed under the granted cell. He was filed
under the one he had left, and stood in a cell the peer already held.

**Who:** anybody with a follower or an escort, copy or not, script classes on or off, when nobody else is in the cell they leave. It
depends on which comes first, the revoke or the crossing, so it does not happen every time. How often is not known: in the live log of
ten days there are 1,319 revokes, but no quest companion, only summoned creatures.

**Severity:** high.

**Fix:** whoever stands in a cell this peer holds is simulated by it. The loop over a held cell takes the puppet script off such an
actor, unless he was handed to another peer (OT3-204). This also covers an NPC whom a quest sets down there from a cell
nobody holds. The peer says so once: `actor <who> came into <cell> as a puppet: simulated here again`. That line in a run shows how often it happened.

**Proof:** Lua runner "finding 1462", in both orders (the next cell held already, or granted after he landed); both fail without the
fix. Who stays in the house nobody holds is still at rest. In the browser: not seen yet; the row `co_9a` plays it.

**Not a cause:** a rule about one's own follower. The leader's first three blows count as friendly, do full damage and do not make
him an enemy; the fourth does, as in Morrowind (read in `npc.cpp`, `combat.cpp`, `forkrule.lua`). A script's `StartCombat Player` reaches
the private copy with classes on and off (tested on the server).

**Needs:** peer rebuild (Lua). Nothing on the page.

**Plane:** OT3-2667
