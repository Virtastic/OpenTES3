# 1802: the leader has killed the one a friend's quest wants dead, and the friend finds a corpse

- **Where:** `server/src/phase/partyphase.ts` (whose world a party that stands together sees).
- **What happened:** "I have done this one, I will help you." A party is in its leader's world. The leader killed the target earlier, so in the
  leader's world there is a corpse, or nobody. The friend, whose own quest still asks for that death, is in the leader's world too and cannot
  do it. The shared actor does stand up again for them (`wanted_rises`, finding 1470), but both are shown the leader's body instead
  (`phase.private_corpse_hidden`). A stranger alone in the same room has no such trouble: they are in their own world.
- **The way out there was:** the leader leaves the room, or presses Sync Up on the friend. Nothing tells them.
- **Who:** every party in which one has done the quest before. **Severity:** high.
- **How it was found:** two friends on the road with the retail tables, one a step ahead (the writ for Odaishah Yasalmibaal): the friend never saw
  him alive for 45 seconds.
- **Fix, OFF by default:** `[rules] partyTarget`. `"leader"` is as before. `"needed"` lends the room: while a member is beside the leader whose
  own quest asks for the death of somebody who stands there in their world and not in the leader's, everybody there is in that member's
  world, as after a Sync Up. It ends when that member goes, or the party parts.
- **Why it is a switch:** it changes whose world the party shares in that room, not only the one actor: doors, chests and other people are the
  friend's as well while it lasts. That is the maintainer's decision.

## Who sees what, with `"needed"`

| | the leader (did it before) | the friend (needs it) | a third member |
|---|---|---|---|
| before the friend comes | own world: a corpse | own world, elsewhere | the leader's world |
| the friend is there | the friend's world: he is alive | own world: he is alive | the friend's world: he is alive |
| the fight | the same actor, can strike it | the same actor | the same actor |
| he is dead | no second kill, no stage, nothing given | the kill, counted once | as after any kill beside a friend |
| his body | theirs was the first one; on this one they find nothing | a copy of their own, as after every kill | a copy of their own, if they helped |
| after it, the friend still there | the friend's world | own world | the friend's world |
| the friend leaves | own world | own world | the leader's world |
| what the page says | the line of a Sync Up: whose story it is | "The party is now in your story." | as the leader |

It is not lent while anybody there is fighting or talking, nor when the leader's own quest wants somebody here who is dead in the friend's
world. With two friends who need him, the first in the party's order comes first, then the other: when the first has searched the body, or has
gone, or two minutes after the kill.

When the friend goes, it is taken back after 1.5 seconds, or when nobody left there is in a talk any more. The talk holds it only
while the friend is online and in the party: when they log out or leave the party it is taken back at once, as when any leader goes. A fight does not hold it: when the friend
walks out in the middle of one, the enemy who was alive only in the friend's world is gone from the leader's screen.

- **Mended after a review (the switch was never on anywhere):** with two friends who both need him and only the first credited, the room went on to
  the second 1.5 seconds after the kill, so the first had no time to search. And when he was killed again before the first had looked, the first's
  copy of that body was emptied like the leader's. Now it is emptied only for somebody who has searched him, has the earlier body as their own
  (finding 1470), or killed him more than two minutes ago. What is not searched yet is kept in memory only: after a restart it counts as long ago.

- **What it does not solve:** somebody the friend must still *talk* to and who is dead, gone or not yet shown in the leader's world (that is the third value, `"story"`: finding
  [2270](2270-the-hero-leads-and-they-are-all-gone.md)); and a kill that no journal
  entry of the friend's asks for yet, because the kill itself begins the quest (the bounties on Ovis Velas and on Variner's ghost, seen).
  Sync Up remains the way for both.
- **Needs new tables:** `victim-refs.json` (`tools/scan-quests.mjs`): 462 places, where the people stand whom a quest wants dead. Without it nothing is
  lent.
- **The leader's copy of the body:** by the code, after a Sync Up a leader who had searched the first body can search the second as well. In a lent room
  they cannot (`noShare` in `worldstate.ts`). Sync Up itself is left as it was.
- **What the leader does get:** the helper's reward for a friend's stage (40 gold in the run), which exists already and has limits of its own.
- **Proof:** `lentroom1802.test.ts`: ten tests, eight of them on the real server with made-up tables and a made-up simulator (switch off, on,
  both ways of dying, two friends who need him, one of them without credit, a ring on the body; when it is not lent). By hand, not in the suite: the quest model on the real server with the
  retail tables, all 83 quests of the plans with a kill as a step, the leader first, the friend after. Switch on: the friend did 75, the room was
  lent in 64, no leader's kills, journal or pack changed but for the 40 gold (one pack line too long to compare). Of the other eight, five are
  killings no quest asks for (five people of the Ashlander camps, whose death only ends a quest), two are the bounties above, and in one the
  leader did not get that far. Switch off, nine of the same quests tried: the friend was stuck in all nine. Nothing has run in a browser or against the real simulator.
- **Ships with:** a peer image build (server and tables). OT3-3065.
