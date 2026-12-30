# 2462: a room's script spoke a frame before its player was said to be there, and its order was dropped

- **Where:** the server: `server/src/core/scriptorders.ts` (`handle`, the check of the cell), `server/src/core/worldstate.ts` (`giveOrder`).
- **What the player notices:** in the Arena the opponent of a duel does not attack. Krish strikes the player who has sided with him. The Skaal of the attack on the village
  do not become werewolves and do not fight.
- **Who:** everybody with the script classes on, alone or with friends. With them off, as on the live server until now, these orders are not taken at all, so the live log cannot show it.
- **Severity:** high: the orders of a quest's fight are lost, and most of these scripts say them once.
- **Root cause:** the page's frame runs in this order: the player's script says which cell they are in; the door is carried out; the scripts of the new room run; what they ordered is sent. The new
  cell is said in the next frame. So behind **every** door, and after every other change of place, the orders of a room's first frame arrive before the cell, and the server refused them as
  "out of reach". It is no distance: a room is in reach as a whole, outdoors the cell and its neighbours are, where the same can happen to a row of cells that has just loaded.
- **Measured** (server logs of 23 and 24 December, build 65b8c54f, script classes on, 41 runs): 98 orders dropped as out of reach, 39 of them with the sender put into that very cell within 2 s, mostly 22 to 116 ms later, 226 at
  most. These are the runner's trips, not doors; that a door does the same is read in the code.
- **Whose orders are said once:** `vivecArenaScript` (Fight 100 and the attack, only in the frame of the change), `wereskaalScript` (the change and the attack), `krishScript`, `treesprigScript`, `mandasGuards`,
  `smugScript` (their calm), `PlagueAthelyn` (the disease taken away), `PlagueOrdBasement` (the ordinator lies stunned), and the "stop fighting" of `rothisScript`, `nartiseGuards` and `BILL_MT_WritBaladas`. Said again by themselves: the attacks of `drenSlaveOwners`
  and `nartiseGuards`, but the page repeats the same order only after a while.
- **Fix (OT3-3446):** an order that only the cell stands against waits for the page's next cell, 2 seconds at most, and is then judged like any other: reach, phase, repeats, the limits of the minute. The orders of one
  player keep their order, and what waited goes before what is said in the room. At most 80 wait for one player (a lair's ten vampires are given seven spells each in one frame); what is over that is dropped at once. If no such cell comes, the order is dropped with the same line as before, 2 seconds later.
  Who leaves meanwhile takes theirs along.
- **Not touched:** what a script did to the world (`world.script_effect`, `phase.capture`) is taken before this check, once, and was not lost. No message about an object was refused too early in those logs.
- **Left open by the review, mended in January (OT3-3450):** an earlier check dropped such an order at once when nobody had loaded the room since the server started and the actor is in none of the tables (`object.out_of_reach`). Of the scripts
  above that is only `mandasGuards`: whoever came first to Mandas' seven guards in Milk was not left alone by them. Such an order waits for the cell with the others now; what is no order is dropped there as before. The last two cases of
  `earlyorder2462.test.ts`; results on the ticket; not played; server rebuild.
- **Proof:** `server/test/earlyorder2462.test.ts`, a real server with a stand-in simulator: the calm 29 ms before the cell; five orders around the change, in order, once each; from afar and into another room: dropped; a flood; a player who leaves and comes back;
  two friends who arrive beside Krish together, with both pages or only the leader's saying the calm: the simulator has him calm toward both. Of the first five, three are red without the fix, the other two guard the limits.
- **Seen in a game** on 65b8c54f with the server mend laid over it (24 December, 09:58 UTC, `bm_skaalattack`, two friends, script classes on, `rc-65b8c54f/n6early-on-server.log`): `wereskaalScript` told both
  wolves in the Greathall to change and to attack 112 to 114 ms before the server knew the player was in the hall. The four orders waited (`werewolf.early` 2, `combat.early` 2), were given 2 to 5 ms after the
  cell, once each and in order, and both wolves went for the player 0.2 s later. The friend came in at 10:04:22 with the same four: the change was already made, the attack was given, and a wolf struck
  them. No order was dropped as out of reach in the whole run. The quest itself was not played to its end: the runner's plan waited for somebody whom the quest had killed, and it was stopped by
  hand. Not shown by it: the Arena, and Krish, whose calm came in time by itself (finding 1444). The release head: ____.
- **Needs:** a server rebuild.
