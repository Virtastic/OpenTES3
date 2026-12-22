# 152: a Travel window closed unbought, then a Recall, door or Propylon, offered the party a free follow

- **Ticket:** OT3-1623 (child of OT3-1063). **Severity:** low. **Status:** fixed, unbaked (client Lua, engine rebake).
- **Where:** `openmw/files/data/scripts/mp/player.lua` (the OT3-79 travel watch), `shared.lua` `tripBought`.
- **What:** the travel watch arms when the Travel window opens and lives 3 s after it closes. Any cell change in that time sent PartyTravel, with fare = the gold drop. A leader who closed the window without buying and then, within 3 s, cast Recall or Intervention, used a door, or had a script move them (a Propylon index's PositionCell) offered every party member nearby a follow for 0 gold: to the leader's Mark, into a house locked for the member, or to a Propylon chamber the member holds no index for.
- **Reproduce:** A (leader) and B in a party beside a caravaner. A opens Travel, closes it, casts Recall at once. B gets "follow A? 0 gold"; yes lands B at A's Mark.
- **Who is affected:** parties. In the single-player game Recall, a door or a Propylon moves only you.
- **Root cause:** the watch did not ask whether a trip was sold. The engine never sells one for under 1 gold (travelwindow.cpp `max(1, price)`, getBarterOffer `max(1, offer)`), and a script or lone teleport is never the window's teleport.
- **Fix:** `shared.tripBought(drop, scriptCause, alone)`: PartyTravel only when gold left the pack and the jump is neither a script move nor a lone teleport. The server is unchanged (fare 0 stays valid on the wire).
- **Proof:** Lua runner 4305/0 with five new finding 152 checks.
- **Propylon audit (pass 89):** the ten Warp_* scripts test `Player->GetItemCount "Index_X"` on the activator (s1244 covers who "Player" is). Indices are world refs (nine) or on Rols Ienith (index_roth); floor takes and NPC loot are per character (findings 060/150), so each friend finds their own. A party follow is offered only for Travel window trips, so a friend without the index cannot follow through a chamber (as in single player), and with this fix not even in the 3 s after a closed Travel window. No Master Index item exists in the retail masters.
