# 1360: one Fargoth for everybody who watched him: strangers pulled him off each other's way

| | |
|---|---|
| Area | quests, scripted scenes, strangers |
| Severity | high in a crowd: `MS_Lookout` cannot be finished while another player watches, or talks to him |
| Who | everybody whose quest sends an NPC walking inside one place: Fargoth (`MS_Lookout`), Galbedir (`MG_Sabotage`), Mehra Milo (`A1_10_MehraMilo`), Hentus Yansurnummu, Satyana, Taren Andoren, the throne room of Mournhold |
| Ticket | OT3-2499 |

**Where.** `server/src/core/scriptorders.ts`, `server/src/core/worldstate.ts` (the travel claim), `server/src/phase/fork.ts`,
`server/src/core/aiwaits.ts`.

**What.** From the lighthouse a player follows Fargoth over seven legs to the stump with his money. The script runs on each
player's page, but all its orders went to the one shared Fargoth:

- a second watcher, who began later, sent him back to the first tree in the middle of the first one's walk;
- every arrival was told to both, so a script took the other one's arrival for its own and went on with him elsewhere;
- while anybody talked to him (his ring is everybody's first quest) each leg waited for up to two minutes;
- whoever came to give him his ring found him walking away, for somebody else's quest.

Galbedir leaves her desk for half a minute so that a player can put the soul gem into it. Whoever began the job half a
minute later sent her away again, or brought her back to the desk in front of the first one.

**How to reproduce.** Two players without a party take Hrisskar's errand and climb the lighthouse at night, the second one
when Fargoth stands at the wall.

**Root cause.** An order to walk inside the cell was the known rest of OT3-357: it moved the shared NPC. An order to
follow, to fight, or to walk to another cell already gave the player a private copy.

**Fix.** An AiTravel inside the cell, from a script or a line of dialogue, now gives the player their own copy of an NPC
a quest touches, as a fight does, without the fight. Everybody else keeps theirs where he was. The copy:

- is shared with the party members a private fight would be shared with;
- can be talked to, struck, killed or told to follow, from where it stands;
- goes when nobody of its world is near, or after ten minutes without an order. A script that still waited for it to
  arrive is told so, or it would wait for good after a login;
- is refused when the cell already holds eight copies: the rest is kept for fights. Then the shared one walks, as before.

The list of who waits for an arrival (finding 703) follows the copy when its player's world gets another key.

**Left as it is.** When the last player of that world leaves, the NPC is back at its post for them; in the single-player
game it stays where it walked to.

**Proof.** `server/test/strangerwalk1360.test.ts`, on a real server with a scripted peer connection: five strangers at
different legs with a sixth talking to him; a logout in the middle; the copy's world changing under it; following and leaving
the cell; a full cell; a line of dialogue; script classes off. The first five were run without the fix and fail there. `forkorders.test.ts`: a stranger's walk beside a
private fight. Not played: `s2156` (two watchers) is written and unrun, and `s184` now looks at the watcher's own screen.

Needs a server rebuild.
