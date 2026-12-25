# 2097: the switch for finding 2095: with the same order to kill, I keep the one I still need

**`[rules] partyKill`, OFF by default. For the maintainer, together with `[rules] partyTarget` ([1802](1802-the-leader-has-killed-them-already.md)).** Ticket OT3-3205.

- **What it answers:** [2095](2095-the-same-order-but-i-still-need-him.md). Two friends have the same order to kill, one strikes, and the other has begun another quest that goes on only by a word of the dead.
- **`"shared"` (the default):** as today, dead for both.
- **`"needed"`:** the friend who struck no blow keeps the person, as they already do when they are not on the killing quest at all (finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)).
  It is the same rule and the same private copies, with one condition more. No new mechanism, no new table, nothing on the page.

## Who sees what, with `"needed"`

| | the killer | the friend with the other quest | a friend without one |
|---|---|---|---|
| the fight and the body | one fight, one body | sees the same body as long as they stay | shares the kill, as today |
| the kill | counted | not counted | counted |
| later, without the killer beside them | dead | **alive: they can talk and finish their errand** | dead |
| later, beside the killer who leads the party | dead | the leader's world: dead, until the leader goes or presses Sync Up on them | dead |
| the order itself | goes on | party credit brings the stage when the killer's journal moves and they are near. Else they have to strike the person themselves, once they are done with them | goes on |

**The price:** a friend meets somebody alive whom the party has killed. **The gain:** no House or guild line closes for somebody who did not strike.

## How far it goes

- Without the switch the friend loses the person in 260 combinations of person, killing quest and other quest they have begun (68 people, retail tables). With it, nobody is lost who has a
  word for the friend that can be said now. Four are still lost at an early step, where their only word comes later in a quest that wants their death as well: Falco (CO_12 10, 20), Graring (CO_8 10, 30),
  Gamin Girith (CO_3 10), Trebonius (MS_Apologies 1).
- A friend with one quest only is not touched by the switch. The first version kept four people for them for a later line of the very quest that wants the death; found in review, mended.
- **Not covered: a quest the friend has not begun.** The rule reads the journal, and nothing in it says that they will want Baladas for the council one day. 72 people can still be lost that way.
- Not kept: somebody killed without an order whose body carries a quest item. In the retail tables no begun quest is lost by that.
- Whoever strikes a blow themselves, or began the fight by their own answer, has killed them, whatever they still needed.
- **With both switches on:** nobody rises while the two stand over the body. When the friend goes and comes back, and their order still asks for the death, the room is lent to them as in 1802: both see the person alive.
- Finding [2096](2096-dead-one-step-too-late.md) is not in it: Hecerinde's death is asked after at 5 and again from 50 on, so one more number is not enough. It needs a list of stages in the table.

- **Proof:** `partykill2097.test.ts` on the real server with a stand-in for the simulator: Eydis on Percius's order and Baladas on a writ, either one leading; a friend without such a quest, and the default, share the death;
  who strikes has killed; both switches together. `questaudit-sides.test.ts` "finding 2097": the rule over all people of the retail files. Not played.
- **Ships with:** a peer image build (server). No engine rebake, no new tables. Without 1180 (not live) it means nothing.
