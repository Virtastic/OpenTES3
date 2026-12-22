# 1186: who left the party in the middle of a walk lost the quest NPC to the others

- **Where:** server `src/phase/escort.ts` (`partWays`, new), `src/phase/partyphase.ts` (`together`, new).
- **What:** friends who set out with a quest NPC share one walk. Someone who left the party (or was removed) and went their own way stayed in
  it for as long as the others walked:
  - a friend who had only come along did not find the NPC at home, so they could not take that quest;
  - a friend with the same quest had the NPC led across the map, and left there, by people they no longer played with;
  - when the leader of the walk was the one to go, the NPC walked on with a friend who does not have the quest.
- **Cause:** the walk ended for a member only with the walk itself (findings 496, 683). Nothing looked at the party again.
- **Who:** parties that split up during an escort. **Severity:** high for that quest while it lasts.
- **Fix (OT3-2540):** a member who is away from the NPC for 8 seconds, with nobody of their party beside it, is out of the walk. For who only came along
  the NPC is at home. For who has the quest the NPC waits where the two of them last stood together, and walks on
  with them when they come back (finding 414). If only friends without the quest are left beside the NPC, the walk ends. Nothing changes on a screen that
  shows the NPC, and a friend who only fell behind, still in the party, keeps the walk.
- **Proof:** `server/test/partyswitch-walk.test.ts`, seven cases on the real server with three clients; three of the first four failed before. The
  sim peer is a test client there. Not seen on a real peer.
- **Ships with:** a peer image build (server only).
