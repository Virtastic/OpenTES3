# 2164: a gift and a quest's reward of the same kind in one moment, on a line that dies: one of the two is gone

- **What the player notices:** the server gives them something (a helper's gold, a friend's share of a quest step, staff), in the same seconds a quest line gives them another of
  the same kind, and the connection fails before their page has heard of the gift. When they are back, one is missing. Of gold the smaller sum is missing: a gift of 7 and a reward of 20 are 20.
- **Who:** whoever is given two of a kind within seconds on a failing line. **Severity:** low: rare, and never more than the smaller of the two.
- **Can a quest be stuck?** Not in any of these stories: with a key, a book and a quest thing none of which they had before, one of the two is always there. A few unique things are asked for
  in number (Rasha's five shirts, Marsus's ten hides), but only the smaller of two gifts is lost. (What is dropped is another matter: 2168.)
- **On the live server (8093645c):** the same kind of loss, by reading; which rows exactly was not tried.
- **Root cause:** `server/src/core/owedgives.ts`. The server keeps a gift as owed until the page shows it, and takes "enough of the same thing" for the gift:
  1. `owedArrived`: the page's report of the quest line's thing is spent on the gift.
  2. `settleOwedGives`: a pack that was told settles the gift as soon as it holds as many as before and the gift's; the quest's own one is among them.
  3. `playerstate.ts` `creditReport`, after a new sign-in: the gifts already on the record count as credited, and a line's report said again is taken off them.
- **Direction of a mend:** a gift is settled by its own number, which the page sends back (`net.givesHad`), and never by something like it. A trial stands on branch
  `ot3-fan-sp1063-p211y` (b112f46e9, on top of finding 1500's second step), **not for merging**.
- **Not before Christmas** (coordinator, 23 December). It is one piece of work with 1500's second step, 1542, the sale of 1899, 2163 and 2168: all of them change what the server counts as owed.

- **Mend (OT3-3284), on ot3-january on top of finding 1500; its tests have not run yet:** a quest line's report settles only what a line gave, never a gift; the gift counts on top of it and
  stays owed; and after a new sign-in what the record holds from a line and what it holds from a gift are kept apart (`owedgives.ts` `owedArrived`, `creditListed`; `playerstate.ts` `creditReport`).
  Point 2 of the root cause is mended by the same counting on top. From the trial b112f46e9; the part of finding 1500 that raised a gift for every report (c9568d9da) now leaves a line's to this.
- **Left:** a pack told five seconds or more after the gift settles it, heard or not (finding 098). If rows stay wrong, the next step is a number the page sends back once it has the gift: the refusals
  of finding 2168 have one already (`refusalheard.ts`).
- **Proof:** `giftbeside2164.test.ts`, four random stories in `everyplace1500.test.ts`, and the table below. Not played. **Needs:** the server image.

## The table a change has to pass

`server/test/oweall2164.test.ts` holds the stories; it is skipped unless asked for:

    OMW_TABLE=1 npx tsx --test test/oweall2164.test.ts | grep '^ROW'
    OMW_TABLE=1 OMW_THING=key_archcanon_private npx tsx --test test/oweall2164.test.ts | grep '^ROW'

Run it on the tree with the change and on the one without. **No row may get worse.** `left 4` means: four more messages reach the server, then none; the page hears nothing from there on.
`back new` is a page loaded anew, `back token` the same page, `back login` the same page signed in anew. All of it is a test server with a model of the page, not a browser.

### 1. Finding 1500's second step, why it waits (6171c05aa against 222e4fbe8)

56 stories each for a key, a book and a quest thing, none in the pack before, each story once; two should be there at the end (one, in the stories without a gift or without a quest).

| | key | book | quest thing | in all |
|---|---|---|---|---|
| right before, one missing after | 10 | 10 | 8 | **28** |
| one missing before, right after | 4 | 4 | 4 | **12** |
| missing before and after | 10 | 10 | 11 | 31 |
| right before and after | 32 | 32 | 33 | 97 |

- The 28 come from one commit (5d96a0adf): the ring story `left 4; gift; quest; lose; back new` was right 5 times of 5 up to the commit before it and wrong 5 of 5 from it on. They are:
  `left 4` or `left 5; gift; quest; lose; back new`; `left 5; gift; quest; put`, every way back; `left 6; gift; quest; put` or `drop`, then a new page, also after a kill;
  `left 9; gift; quest; declare; lose; back new`. Before, two mistakes cancelled out: the quest's report was spent on the gift, and the quest's own thing stayed owed.
- The 12 are `left 2` and `left 3; gift; quest; lose`, back on the same page.
- And one without any gift: `rush; loose; drop; lose`: a ring picked up and another dropped in one moment, then the line dies: one ring short, 8 times of 8, where it was right 8 of 8.
- With two rings and some gold in the pack before, 84 stories: gold is lost in the same 24 before and after (the smaller of gift and reward); of rings 8 before, 3 after, one of them new.
- Random stories with gifts (`everyplace1500.test.ts` of the stack, `OMW_GIFTS=1`): 9311, 9325 and 9357 go wrong before and after alike; 9108, 9112, 9119 and 9127 go wrong after,
  before was not noted. Not traced: 9173 (a ring short, only tried after) and 9340.

### 2. Finding 1559 alone, why it waits too (0c172acf5 against d074f28b3)

Stopped half-way, when it was clear that neither half of it goes in: one round of the ring (205 stories) and 51 of the key's 56. The book, the quest thing and the second round were not run.

| | ring | key |
|---|---|---|
| right before, wrong after | **2** | 0 |
| wrong before, right after | **18** | 0 |
| wrong before and after | 52 | 14 |
| right before and after | 133 | 37 |

- The 18: a thing dropped and back in the pack at once, then the line or the server goes (12: a ring, gold, a shield that was the only one), and six where things came and went in one moment.
- The 2, each seen once: a ring picked up, the answer never heard, the server restarted, a page loaded anew, and then another ring from a quest or a chest: one ring short.
  They come from the half that writes into the record what a session's end took back (by reading).
- The other half, one line in `playerstate.ts` `noteLeft`, was wrong in 4 of 36 stories of another reviewer, where the tip has all 36 right. How is in ticket OT3-3290 and not here.
- This table has no story in which a thing is used up, or in which the page reports a thing that a refusal put back. The next attempt needs both.
