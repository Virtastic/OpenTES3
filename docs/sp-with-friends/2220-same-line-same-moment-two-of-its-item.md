# 2220: friends choose the same rewarding line in the same moment, and one has its item twice

- **Where:** `server/src/core/quests.ts` (`journalEntry`, `creditMember`), `server/src/core/owedgives.ts`.
- **What the player sees:** two friends on the same quest stand before the same person and choose the same line. Now and
  then one of them walks away with two of what it gives.
- **Who:** friends who hand in together. The two choices have to fall within about one trip of a message to the friend
  and back, some 50 to 300 ms. 439 stages of the retail tables give items (471 different ids,
  quest things and unique ones among them); none of them lists gold. Once per person and line. **Severity:** low: nobody
  loses anything. Not looked for in the live log.
- **Root cause:** each page plays its own line and has its item at once. The server credits the step of whoever it heard
  first to the other one, item included, because that one's own report has not come yet. When it comes, the stage is there
  already and the report is passed over: nobody notices that the item is there twice. Rank and reputation in a guild have
  a guard against this on the page (finding 1282), items have none.
- **Fix, server only:** for somebody who is talking or has just talked, the credited item is owed at once, as before, but sent
  1.5 s later. It is not sent if by then their own page has reported both the stage and the item, as given by a line. The
  stage alone is not enough: their own script can write it and gives nothing. An item from the floor or from somebody else
  does not count either. Whoever is not talking gets it at once, as before. A session that ends in between has it in the record.
- **Proof:** `sameline2220.test.ts`, on the real server with model pages: two rings before, one after. Nobody is left without it,
  with a line of their own, with a script of their own, and with neither: they had one or three already, pick one up, are
  given one, put one down, leave through a door, die, lose the line, reload, the server stops or is killed; the pack's report
  before the stage; two lines with the same item; the next line takes it; six friends of whom one, three or six say the line. A server
  killed in that moment can leave one too many. Not played in a browser.
- **From the reading:** when a second credited one was sent while the first was not reported yet, the page's report of the first settled both,
  and a line that broke in that moment lost the second for good. What is sent and not reported counts now (red before, green after).
- **The walk of `bloodmoondrops.test.ts`** went to the next person 95 ms after a credit, before the thing was there (the white helm, `BM_MoonSugar`
  100); it waits now, as anybody's way there does. 66 quests, 591 runs, no complaint.
- **Second part: reputation, skills and attributes** (`SelfRaise`) follow the same rule now. For somebody who is talking the raise is on the
  record at once, as before, and the page is told 1.5 s later; not at all when a line on their own page has written the stage by then. A
  stage their own script wrote does not count: it raises nothing. Four cases in `stageraises736.test.ts`.
- **Not covered:** see the ticket.
- **Needs:** a server rebuild. Plane OT3-3328.
