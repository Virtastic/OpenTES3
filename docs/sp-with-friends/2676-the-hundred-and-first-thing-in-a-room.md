# 2676: In a room the hundred-and-first thing threw out the cheapest one

- **Where:** `server/src/core/worldstate.ts` (`spawn`, `roomTakes`, `expireLitter`), the caps of OT3-167. Ticket OT3-3676.
- **What the original does:** what is laid down in a house lies there for the whole game. A house in town is where people keep things.
- **What the player notices:** after a hundred things on floors and shelves of one room, each new one makes the cheapest of theirs vanish. A line says so, at most once a minute.
- **Who:** whoever uses a house in town as a store. Not in a stronghold or on the estate (330).
- **Severity:** medium: things are gone for good, though the cheapest first (2361).
- **Fix:** in a room the hundred-and-first is refused: it stays in the pack, with the line that exists for a full place ("This place is too cluttered to drop anything more here."). Outdoors as before.
  - A thing of a quest, a thing there is one of, and what a script or the simulator lays down are not refused by this. (A refused
    placement of a script is taken away by the page, so it would be gone.) They end at two hundred of one account's: all scripts of the
    game together lay down four rings and some lights, so no game comes there.
  - A stack is refused whole and comes back whole; a thing off the paper doll comes back as the same thing, with its wear and charge.
  - A refusal nobody heard, because the line broke or the page was closed: the thing is in the record and comes back with it (2168).
    Picked up again before the refusal came: nothing is moved a second time.
  - Each friend in the room has a hundred of their own. A stronghold, the estate and the Skaal house have no such limit, as before (330, 2621).
  - Whoever has more than a hundred there keeps them all; laying down begins again below a hundred.
- **Five hundred in all, for everybody together:** who has their share of them (500 divided by the people who have things there, present or not) is refused. The
  others still lay theirs down, and nothing goes for it, whoever it belongs to. **The price:** a room many people use grows past 500, by the
  share of each newcomer: about 1,160 with twenty people who all lay down what they may. At 1,200
  nothing more is taken by hand; the rest up to 2,000 is for the simulator, quests and scripts. What 1,200 things in one room cost a weak machine has not been
  measured. In the first version of this mend the cheapest thing of whoever had the most there went instead.
- **Who counts:** the server alone. The page and the simulator have no limit of their own.
- **Proof:** `server/test/roomthings2676.test.ts`: the refusal; one thing and a stack with the line dying after every message, three ways back; a late
  refusal; picked up before it; wear and charge; a friend's room; quest thing and script; more than a hundred; a full room from both sides. A
  home: `strongholddrops.test.ts`. The page: "finding 2676" in the Lua runner. Scenario s2448 lays down a hundred and one in a shop, then a pile of
  five and the dagger out of the hand. All written, none run.
- **Needs:** a server rebuild only.
