# 684: friends who go on together without the leader do not share a world (open, a decision)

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
- **Proposal:** members out of the anchor's reach follow the first of them in join order, with the same grace window.
  Server only; the anchor's name in `PhaseShift` and `PartyState.phase` must then be the member they follow. OT3-2032.
