# 1759: the horker that shows the way got everybody who saw it a mark

- **Where:** `server/src/core/worldstate.ts` (`followClaim`).
- **Who:** every player on Bloodmoon's water quest (`BM_Water`) and every friend beside them. **Severity:** medium: the quest goes on, but the mark
  (`follow_claim`) is the one for a forged claim.

The horker is the one actor placed in the three game files whose own record escorts "the player". A page that sees it reads that and says "it
goes with me". Nobody talked to it, so the server refused, and marked the player. The refusal is right: what starts the swim is the order of
its script (`swimmerscript`). Now there is no mark. An escort claimed for anybody else without a talk is still one.

## The ten scripts that start a follow without a talk, with script classes on

Each was played on a real server with the tables of the retail files: the order, the page's own report of it, and the first player coming
back after a lost page. No mark, no refusal and no chat line in any of them.

| script | who | alone | with a friend at the same step |
|---|---|---|---|
| `slavescript` | the slaves (153 placed) | own copy | one copy for both |
| `eleedalscript` | Eleedal-Lei | own copy | one copy |
| `baladascenturion` | the centurion of Baladas | own copy | one copy |
| `whiteguarscript` | the white guar | own copy | one copy |
| `dulniscript` | Urvel Dulni | own copy | one copy |
| `beastbearscript` | the bear of the Beast Stone | own copy | one copy |
| `trackerscript` | Rolf Long-Tooth | own copy | one copy |
| `colonyhroldar_b` | Hroldar the Strange | own copy | one copy |
| `krishscript` | Krish | own copy | one copy |
| `swimmerscript` | the horker | own copy | one copy |

- After a lost page the copy can be gone for up to five seconds; then the server starts it again where it was. Seen for a slave, Urvel Dulni and
  Krish. This is not a fault.
- **Proof:** `server/test/swimhorker1759.test.ts` on a real server, alone and with a friend, and a count over the three game files that no other
  placed actor has such a record. The table is from a run of its own that is not in the suite. Not run with an engine: how the horker swims was not looked at.
- **Needs:** server. **Ticket:** OT3-3059.

## Seen in a game: the white guar still brings marks

In the class matrix on 65b8c54f (12-23, one real page, script classes on) the page said "it follows me" of the white guar twice, the first time on
entering its cell. The server refused both as `follow claim without the conversation`, and each is a mark (`follow_claim`). So "no mark in any of
them" above holds for the test, not for this script in a real page. The quest's step was written all the same. The mark is a count for the
moderators and quarantines nobody. Why the page's claim was not covered by the script's order has not been looked into. After Christmas (OT3-3059).

It is not the slow simulator. The same quests were played again on 65b8c54f with finding 2213 mended (12-24, `p2213matrix-on-server.log`): the
longest simulator frame was 0.41 s, and the white guar (`c:289083:1`, cell 9,15) brought the same two marks, 4 s after it was shown and 12 s
later (01:00:17 and 01:00:29 UTC; in the first run 5 s and 12 s). The
runner reached the end of the quest, but with help: it is placed beside the guar, stays about 2.5 s, and set stage 60 itself.

**Not known: whether the guar leads the way in a real page.** In both server logs there is no script order for it, only the two refused claims,
while the orders of other scripts are there. The run says nothing either way, because the runner does not walk behind the guar. The quest cannot
stop on it: whoever finds the dead woman without the guar gets 65, which counts as 60 (`docs/quest-audit/script-orders.md`).
