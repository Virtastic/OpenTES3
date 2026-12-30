# 684: friends who go on together without the leader do not share a world (built behind a switch that is off)

- **Where:** `server/src/phase/partyphase.ts` (`wanted`).
- **What:** a party shares one world only near its anchor (the leader, or the member the leader synced to). Everybody
  else stands in their own story, also when they stand side by side. If the stories of two such friends differ in a cell,
  a private fight one of them starts is invisible to the other, who sees the same NPC standing there calm.
- **Not affected:** friends whose stories of the cell are equal, and enemies outside the phase tables.
- **Reproduce:** three friends in a party; two of them each have one unrelated dead NPC of their own in the cell; the
  leader walks 40 cells away. After the grace window the two have different peer tags, and when one strikes a townsperson
  the other's tag is not the phase the copy fights in. Seen in a test on the wired server, not on a real peer.
- **Who:** parties of three or more that split. **Severity:** high when it happens.
- **Why it is not fixed here:** it is the written rule (OT3-273), and the page tells players so ("Back in your own story.
  Walk back to {name} to share theirs."). A shared world also hides things: a quest giver one friend killed would be gone
  for the other while they are together.
- **Built (OT3-2032, decided by the maintainer on 24 December):** `[rules] partyAway = "together"`. Members who are not with the leader, or whose
  leader is offline, and stand beside each other share the world of one of them, with the same grace window:
  - whose: the one the others follow already; else somebody in the middle of a quest who needs a person there that the others have dead or gone;
    else the first in join order;
  - whoever would lose somebody their own quest needs stays in their own story, as today. So the hidden quest giver above does not happen to
    people the quest tables know;
  - nobody's world changes in a fight of theirs or in a talk, and whoever has just killed the one they came for stays where the body lies until they have searched it
    (two minutes at most). The friends may come to them. Without this they followed a friend within two seconds of the kill, into a world where that person was long dead;
  - who is needed is asked at every step: that somebody is counts at once, that nobody is any more after ten seconds, so two friends who walk along the border of a cell
    do not change worlds with every crossing;
  - a talk is finished first, a fight before the leader's door stays one's own, and whom a member follows follows nobody;
  - the page is told the name of the member they follow. No text had to change: "Walk back to {name}" still names the leader, and that is right.
- **The default is `"own"`,** exactly as before. Turning it on for players is a separate decision, after a run in a browser with three.
- **As without the switch:** when the leader comes back, everybody near is in the leader's world at once, body searched or not.
- **Not covered:** a chain longer than one cell each way falls into two groups. Quests of each still go forward by the party credit alone.
- **Proof:** `awaytogether684.test.ts` (rules, and three friends on the wired server). Not played. **Needs:** peer image only.
