# 414: an escort left behind never followed again, and many quests order the follow only once

- **Where:** server `src/phase/escort.ts` (abandonment, logout, restart), `src/persist/playerstore.ts`,
  `src/core/worldstate.ts` (`variantFollowClaim`).
- **What:** an escort copy ended for good after 120 s with no member near (a long Recall trip), when its
  character logged out, and on every server restart. The NPC then stood at rest, and only a new
  dialogue order could start it again. In vanilla the NPC keeps its AiFollow, stands while you are
  away, and walks on when you return.
- **Reproduce:** `server/test/escortwait.test.ts`: start, cross a cell, leave for longer than the grace,
  come back: no escort.
- **Who:** anyone who leaves an escort. **Severity:** high: the quest cannot be finished as an escort.
- **The per-NPC check** (retail ESMs, `dialogue-filter.mjs`, each start line's own journal and locals
  applied, then the speaker's follow topics and greetings asked with every choice). 66 speakers have a
  line that orders a follow or escort of the player (the earlier count of 62 used a narrower match).
  For 38, every start can be ordered again. For these 28, at least one start cannot:
  fonus rathryon, relam arinith (orders Rabinna), larienna macrina, falura llervu, vedelea othril,
  drerel indaren, hlormar wine-sot (one start orders Sosia Caristiana), satyana, paur maston, sinnammu mirpal, pemenie,
  reeh_jah, baladas demnevanni (orders his centurion), botrir, edras oril, ralen tilvur,
  ragash gra-shuzgub, viatrix petilia, frelene acques, llovyn andus (orders Corky), high_pockets, thrud,
  rigmor halfhand, draugr_aesliip, bm_riekling_krish_uniqu, falx carius2, gidar verothan, unel lloran.
  All of the NPCs they order are phase-relevant, so all of them go through escort.ts.
  Limits of the check: it knows only the journal and locals the start line itself sets, so a start that
  relies on other state (falura llervu, gidar verothan, sinnammu mirpal) may be restartable in play. It
  does not judge whether each quest has another way to end. The fix does not depend on the list.
- **Fix:** each member's record keeps, per escorted NPC, that it still follows them and where the server
  last placed it (`PlayerDoc.escortWaits`, written at the start and at each crossing). The 2 s escort
  sweep starts the escort again, with its AiEscort destination, when that character is in or beside the
  cell and their fact still has the NPC there. An arrival, a non-follow order, a death or staff
  `/forks end` drops it. The client's own "follows nobody" report about the at-rest puppet, outside a
  conversation, does not. A copy that was lost, or a full phase budget, is retried every 15 s silently.
- **Proof:** the first two tests failed first ("the escort re-attached with no dialogue", "back home: it
  follows again"); four pass now, covering return, home cell, restart, relog, order, death, arrival and
  a lost copy. factremap.test.ts covers the content-list remap. Not yet seen on a real peer.
  Needs a server rebuild (peer image), no engine rebake. OT3-1816.
- **Open:** escorts lost before this fix have no wait recorded and stay at rest (staff row 2 of
  PLAYTEST-OPS). A staff quest reset while the NPC waits in its home cell does not drop the wait.
