# 2380: the owner went in first, and for the friend behind them the house was gone, door and all

- **Where:** server `src/phase/partyphase.ts` (`wanted`), `src/server.ts` (`beyondDoor`, new).
- **What the player sees:** you follow a friend to their stronghold. They open the front door and go in. You are some steps behind, or look at the garden first: between 1.5 and 3.5 seconds later walls,
  staff and front door are gone, and you stand on a bare hill. The same at Raven Rock, and at every tomb, cave or ship whose way in the leader's quest has opened: the ice is back in the doorway while your friend
  fights inside. Also the other way round: whoever leaves the house first finds it gone behind them.
- **Way out before the mend:** the party's Follow button, or the leader comes out again.
- **Cause:** a friend sees the leader's world while the two are in sight of each other, with 1.5 seconds of grace. In sight means the same cell or a neighbouring one outdoors. A room inside is in sight of nothing, so
  going in through a door counted as having walked away.
- **How to reproduce:** A has a stronghold and leads, B has none. Both stand at the front door. A goes in, B waits five seconds.
- **Who:** every party whose members are at different stages of a stronghold, Raven Rock or one of Bloodmoon's quest dungeons. **Severity:** high: "come and see my house" and "help me in there" fail at the door.
- **Fix (OT3-3360):** while the leader is indoors beyond a door of the place where the friend stands, and something in that place is built, opened or shut in one of the two worlds only, the friend goes on seeing the leader's.
  Who comes to the place later, while the leader waits inside, sees it too. People do not count, only walls, doors and things: in the street of a town, with the leader in a shop, the friend is in their own world as before.
  Inside a stronghold the rule of the owner and the guest is unchanged. Quest credit and shared effects still ask for the two to be in sight of each other.
- **Its edge** (shown by the reviewer before it was merged): whom the friend kills in the yard while the leader is indoors is dead for the friend alone, and in the leader's world he would stand up again before them, kill after
  kill. So a private fight there goes on in the friend's own world from its first blow, as it does when a leader walks away, and after a kill the friend stays there while the leader is indoors: he stays dead, and the house
  is gone until the leader comes out.
- **Left as it is:** a leader who teleports from one room into another is taken to be behind the last door they used until they go outdoors; the friend sees their world so long, or until they leave the place.
- **Also so:** what the friend's own quests have built counts as a difference too. A friend who is ahead of the leader now goes on seeing the leader's world while the leader is indoors nearby, where they used to get their own back after
  1.5 seconds; what their own quest has brought there is not to be seen until one of the two moves on.
  Since finding [2206](2206-the-leader-one-room-on-kept-the-friend-with-the-dead.md) all of this holds only for a friend who stands outdoors, and not when a quest of theirs still needs somebody there who is dead in the leader's world.
- **No longer covered since finding 2206** (there it is as before this mend: the friend is in their own world while the leader is beyond the way in): the ladder to Bamz-Amschend in Plaza Brindisi Dorom, Thirsk's hall, the Caverns of Karstaag, and Raven Rock's bar,
  mine entrance and Factor's Estate. Those cells are indoors. Nobody is shut out for good: the way opens with the friend's own quest (the ladder shows itself from TR_Bamz 10 on, which Fedris Hler or Tienius Delitian gives), or beside the leader.
- **Proof:** `ownerwentin2380.test.ts` on the real server: red on the old code for a stronghold and for Raven Rock, green now; a shop in town is unchanged. `leaderout2380.test.ts`: the friend's private fight with the leader beside them,
  staying in, coming out in the middle and coming out after the kill, each with and without a third friend indoors, and a step from a talk: whose record has him dead, who may open the body, whose quest goes on. All ten
  cases give the same with and without this mend.
- **Played:** s2233, red on 65b8c54f without the mend, PASS on the release head 36aaf16f6 (24 December, 16:09 UTC): a Redoran stronghold, the leader indoors, the friend in the yard. Raven Rock and the
  tombs of Solstheim are not played.
- **As before, for January:** the leader comes out after the friend has killed somebody alone: the friend follows the leader again, for whom he lives, and he stands there before the friend once more. Their own record keeps him dead.
- **Ships with:** a server rebuild. No engine rebake, no table.
