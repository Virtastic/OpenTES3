# 1600: the friend who fell behind lost the one they were both bringing home

- **Where:** `server/src/phase/escort.ts` (`orderOnEscorted`), `ahead` in `server/src/server.ts`.
- **What:** where an escort arrives, the NPC's own script writes the quest's next stage and lets the NPC wander. The stage goes to whoever is
  there (the leader's page measures the leader's distance), and to friends beside them. The order to wander ended the walk for every member of it,
  also for a friend on the same quest who had fallen behind. Their journal stood where it stood, and the NPC no longer followed them.
- **How to reproduce:** two friends in a party, both on MV_TraderAbandoned with Pemenie following. One stops on the way, the other brings her to
  Gnaar Mok. The first one comes after: she stands there and does not follow, and her script writes the end (90) only while she does.
- **Who:** a party member on the quest who is out of sight when the other arrives. Whoever was logged out at that moment was never hit.
- **Severity:** high: 18 of the game's escorts have no second line that orders the walk, so the quest could not be finished.
- **Fix:** if the quest of whoever ended the walk went on with it and the friend's did not, the friend's walk is kept: the NPC waits where it stands
  and follows them once they are there (up to 15 s later). About a dozen scripts stop the NPC first and write the stage after that (Falura, Mirpal, Huleeya,
  Tenyeminwe), so the server looks again for ten seconds. Told to stay with no quest moved on, the NPC stays for everybody, as before.
- **Proof:** `escortleftbehind1600.test.ts`, seven tests: both orders of the script failed first; dropping the connection at the start or on the
  road, for either friend, was right already and is held now. 126 neighbouring escort tests unchanged and green. Not seen on a real peer yet.
- **From the review:** only the quest that has the NPC walk counts, and only while it is open for the friend. Six quests name Apronia; a leader who
  was further in another of them and told her to wait left her following the friend. So did a friend whose own quest had ended another way, at
  a lower stage (Tul's has six endings from 50 to 110), and no line is left then to send the NPC off.
  Where the walk is its quest's last stage (Sinnammu Mirpal) or no stage orders it, every quest that names the NPC counts as before. Three more
  tests; the two played on the server failed first.
- **Left as it was:** a friend who stands beside the arrival but has not touched a key for a while gets no credit, and the walk ends for them too. Read, not tested.
- **Ships with:** the server (peer image). No engine rebake. OT3-2834.
