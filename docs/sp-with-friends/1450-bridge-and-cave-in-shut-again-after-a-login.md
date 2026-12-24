# 1450: after a new login the oil bridge was up again and the rocks lay there again, for good

- **Where:** `openmw/files/data/scripts/mp/stageanims.lua` (`KEPT`, `localRestored`), `quests.lua` (`MP_MemberVarUpdate`).
- **What the player notices:** in Sotha Sil you pull the lever in the Dome of Udok, the bridge comes down over the burning oil, and you stop for the
  night (or the page reloads). The next time the bridge is up and the lever only clicks. It is the only way on, and nobody can teleport out of there.
  The same in Bamz-Amschend: the satchel charge has blown the cave-in in Radac's Forge away, and at the next login the rocks are back, the charge is
  gone and nothing can be done with the rocks. That is the only way to the weather machine.
- **Who:** everybody who logs in again, or whose page reloads, between opening the way and passing it, or who comes back later. Script classes on or
  off. **Severity:** high, the Tribunal main quest stops.
- **Root cause:** both scripts work once and remember it in a local (`SothaOilLever` state 1, `cavein_script` state 4). The local is the
  character's: it is filed and comes back at the login. What opened the way is an animation (Death1), and that lived only in the page that played
  it; a desktop save keeps it. The fault of finding 186 (Akulakhan), where a quest stage says that it was played. Here only the local does.
- **Fix (OT3-2703):** when that local comes back from the server, the page puts the group at its end and holds it there, as for Akulakhan. Friends are
  not touched: each has their own lever and their own rocks. Characters already stuck are free at their next login.
- **All retail scripts that play a terminal group were read:** EndGame (186), these two, the Heart (hides itself, 887), Dagoth Ur's sparkles, corpses, and
  the rockslide in the Abandoned Crypt: it falls behind the player, so without it one way more is open, none less. The two-way
  levers of Sotha Sil start shut and open at the next pull. (Not where the door itself was clicked on just before its lever, and then worse at the first one: [2281](2281-the-first-door-of-the-clockwork-city-stayed-shut.md).) The ice wall in the Halls of Penumbra stands again too, but nothing is needed behind it once
  the stage is written: looks only, left.
- **Proof:** Lua runner, "finding 1450" (the bridge and the rocks: two of six checks need the fix), and `stageanims.test.ts` on the retail files. Not
  played: scenario s2178 (written, unrun) stands on the bridge before and after a relog; that the collision follows the held group is its question.
- **Needs:** an engine rebake (client Lua).
