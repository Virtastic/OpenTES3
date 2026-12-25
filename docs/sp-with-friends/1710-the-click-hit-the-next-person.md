# 1710: the Players list moved under the pointer, and Block, Duel or Trade took the next person

- **Where:** `play/index.html` (`renderSocial`, the Players tab; the friends tab in part).
- **What the player notices:** they scroll to somebody in the O panel to block them. In that moment somebody else joins or leaves,
  the list moves by one row, and the click blocks, mutes, challenges or asks to trade with the next person: these act at once and ask nothing.
  If anything changed while the button was down, the click did nothing. The keyboard focus was gone after every change.
- **Who:** everybody, more often the fuller the world. **Severity:** high: the wrong person is blocked, and the right one is not.
- **Root cause:** the whole panel was built anew whenever anything it mirrors had changed, whichever tab was open. By name (since
  [1709](1709-only-the-first-hundred-players.md)) a newcomer lands anywhere in the list; in the order of joining, before that, somebody leaving moved the rows as well.
- **How often:** run in Chromium with this page, 255 others, 12 changes of a friend's cell (one per 10 s beat) and 18 joins or leaves, which
  is two minutes of a world where people stay an hour (an assumption, not a measurement of the live world):

  | | before | after |
  |---|---|---|
  | panel built anew | 29 times | 0 times |
  | rows built | 7,433 | 18 |
  | main thread, processor slowed 6 times, the page's idle polling included (two runs on a shared machine) | 29 and 41 s | 6 s |
  | click on Block after somebody above left, or joined | the next person | the one aimed at |
  | a change while the button is down | click lost | click taken |
  | keyboard focus after a join | lost | on the same button |
  | scroll position | kept | kept |
  | friends tab: a finger comes down on Remove just after an invitation pushed the list down | another friend removed | nothing sent |

  There is no row that opens; the report question names its person and kept the right one before as well.
- **Fix (OT3-2842; two commits, the second for touch screens):** the list stands still while it is open. Who comes is added at the end; who goes keeps the row, marked offline with the
  word the friends list uses; back again, they have their old row. It is in order by name again when the tab or the panel is opened anew.
  Only rows that changed are built. Nothing is drawn while a button is held down (at most 5 s). When the panel changes by itself, it
  remembers for half a second which button was where, and a click or a tap is taken only by the button that was in that place before.
- **Left:** a click refused this way says nothing; it has to be made again. Not
  tried in Firefox, nor in the running game. A search field, or a question before Block, would be a product decision.
- **Proof:** `playerrows1709.test.ts` (four 1710 cases; not run on the old page, which has none of these functions), and the table above,
  with real mouse and touch events on the page before and after, without the game running.
- **Ships with:** the page only. The live build 8093645c draws the whole panel anew too; there the list is in the order of joining, so a leaver moves the rows.
