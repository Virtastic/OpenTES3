# 2370: thrown out of the guild for an evening, and the points of every errand the friends finished were gone for good

- **Where:** `server/src/core/quests.ts`, `creditStanding`.
- **What:** you strike a guild brother by accident and are thrown out. Your friends go on with the guild's errands and you stay with them. Party credit writes each finished
  errand into your journal too, but the points with the guild and the rank went only to members in good standing.
- **What you lost:** after you have made amends the errand is done in your journal, so nobody offers it again. Its points never come.
- **Why that matters:** the last rank asks for a fixed number of points, and some guilds have hardly more to give (retail files, the most each quest gives, added up):

  | Guild | Points its last rank asks for | Points all its quests give |
  |---|---|---|
  | Imperial Legion | 100 | 125 |
  | Temple | 125 | 140 |
  | Thieves Guild | 125 | 157 |
  | Fighters Guild | 125 | 175 |

  Four Temple errands of 5 points finished while you were out, and the last rank is out of reach.
- **In the original:** the steward does not talk business with somebody thrown out, so alone the errand waits for you. The commands themselves (`ModPCFacRep`, `PCRaiseRank`) do not
  ask whether you are thrown out.
- **How to reproduce:** three friends on an errand of one guild; one is expelled; the leader hands the errand in. Compare the guild's points of the other two.
- **Who:** friends in one party of whom one is expelled. **Severity:** medium. Rare, but it cannot be made good.
- **Fix (OT3-3337):** points and rank are kept on the record while you are out. You stay out: only your own amends end that. The page gets the new figures without a word about being
  out or in, so a message that crosses your amends does not throw you out again.
- **Proof:** `server/test/expelled2370.test.ts` (the real server, three friends, amends, a new login), `points1801.test.ts`, `questcredit.test.ts`; the page's side in the Lua
  runner. Not played in a browser.
- **Left as it is:** a page that knows of the expulsion before the server does (within a second) still refuses the points. If your amends cross a credit on the way, the record falls back to
  the old points while your page shows the new ones: they are gone at the next login, unless another change with that guild is reported before. Points already lost are not given back.
- **What to do until this is live:** make amends before your friends hand the errand in, or stay away while they do.
- **Ships with:** a server rebuild. No engine rebake.
