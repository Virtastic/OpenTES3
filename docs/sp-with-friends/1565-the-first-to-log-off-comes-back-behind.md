# 1565: whoever led and logged off first comes back to a party in the friend's world

- **Where:** server `src/core/social.ts` (`sweepAwayLeads`).
- **What happens:** two friends play. The leader logs off first and the friend plays on. After two minutes (`partyLeadGraceSec`, 120) the lead
  goes to the friend, and it stays there. The next evening the friend is further in the story, and beside them the old leader sees the friend's
  world. Somebody the old leader's own quest still needs may be dead or gone there.
- **Who is on first the next evening decides it:** if the old leader has been on for two minutes before the friend comes, the lead is theirs
  again by the same rule. If the friend is on first, or both come at about the same time, it stays with the friend.
- **How often it can matter:** of the 757 planned quests, 222 have a person who stands only once in the game and whom the quest itself kills
  (177) or, at one of its stages, takes away (62) while one of its steps is to talk to them. This is an upper bound: the count does
  not look at whether the step comes before or after.
- **The way out today:** Sync Up on the one who is behind, handing over the lead, or standing apart (then each is in their own world). Nothing
  tells the players so.
- **Who:** a party of two or more whose leader stops first while another plays on. **Severity:** medium.
- **Related:** [1802](1802-the-leader-has-killed-them-already.md) (the same trouble for one target, `[rules] partyTarget`, off by default) and
  [1563](1563-the-lead-went-to-whoever-loaded-first.md) (the lead after a restart of the server, fixed).
- **State:** not changed. It is a decision for the maintainer (OT3-3242).

## The decision

| | what it does | for | against |
|---|---|---|---|
| A (now) | the lead stays with the friend | nothing changes under anybody's feet at the login | the one who is behind meets the dead and the gone |
| B (recommended, after the release) | whoever lost the lead only by being away gets it back when they return | the party is again in the world it was in; the one behind usually is the one who was away | the one ahead sees people alive again whom they have killed; not while anybody there fights or talks |
| C | the party is in the world of whoever is furthest behind | right most often | "behind" differs from quest to quest, so the world would change often |

- **How far it is proven:** read in the code and counted over the retail files. Not played.
