# 1911: In a crowd everybody past the twelfth was a statue, and your party could be among them

- **Where:** `openmw/files/data/scripts/mp/global.lua` (`MP_MoveBatch`: who is walked), `puppet.lua` (the tiers), server setting `[limits] lodNearMaxAvatars` (12).
- **What:** a page walks twelve other players; the rest are put where they are now and then, in steps of up to 1,024 units.
  1. The rest took nothing else over either. Somebody ten steps away who turned round, sneaked or drew a sword kept the heading, the posture and the empty hands
     they came with. The same for everybody far off.
  2. The twelve were the nearest. A party member behind twelve strangers was a statue.
  3. The twelve were chosen anew for each batch of poses, from those who were in it: only who moves is. So the choice changed with who happened to
     move, and two people at the same distance took the place from each other in turns: they stopped and ran in turns.
- **Reproduce:** twenty people in one square, some of them walking.
- **Who:** everybody where more than twelve players stand together. **Severity:** high in a crowd (looks only).
- **Live:** yes, in the build that is live (8093645c).
- **Fix:** who is not walked still turns, looks, sneaks and draws. The twelve are chosen four times a second from everybody in view who has moved in the last two seconds
  (review: without that, twelve people who stood in a square kept the places, and the only one who walked through was moved in steps): the party, then friends,
  then the nearest (the order of the names, finding 1705), and whoever has a place counts a fifth nearer, as at the display cap (OT3-2773).
  The simulator no longer sorts players for tiers its avatars do not have.
- **Left:** the thirteenth still moves in steps where the page has no time for more (finding 1912).
- **Proof:** Lua runner, `otherplayers.lua`, the checks "1911", and block 457. Not seen in a running game with twenty people; the frame time was not measured (a turn is
  one more control on a body that is animated anyway).
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-2988.
