# 2548: the lead was handed over while a friend talked, and the one they talked to was gone

- **Where:** `server/src/phase/partyphase.ts` (`step`, `heldByTalk`).
- **What the player sees:** three friends in a party, one of them talks to somebody. The leader gives the lead to another, or lines the party up on another. If that one's story has the person dead or elsewhere, the
  person vanishes from the page in the middle of the talk, and "come along" is refused. Most people offer to come along only once.
- **Root cause:** a party that stands together sees the world of one of them. The guard of [2098](2098-gone-in-the-middle-of-our-talk.md) held back only somebody who followed nobody yet. Whoever followed the
  old leader changed over to the new one at once.
- **Who:** parties of three, or two where the one who talks is given the lead, whose stories differ in the place. **Severity:** medium, rare.
- **Fix (OT3-3417):** whoever talks stays in the world they talk in until the talk is over, as long as they stand beside the one whose world it is and both are in the same party. Then they go over, within two seconds. If they are
  given the lead themselves it is the same. Whoever leaves the party, or whose old leader walks away, changes at once as before.
- **After it:** the walk is written and kept for them. While the party stands in a world where the person is dead they do not see them; once they are out of it, or it is lined up otherwise, the person follows them.
- **Proof:** `server/test/talkjoined2098.test.ts`, "2548" (the lead handed over, Sync Up, the lead given to the one who talks; leaving the party is as before). Seen on 23 December on the real server with model pages. Not played.
- **Also on the ticket:** somebody who leads an NPC in the leader's world is taken out of the party, and the others see him no more though they were walking with him: that is [2069](2069-the-party-ended-and-he-was-on-one-screen.md).
- **Needs:** peer image (server).
