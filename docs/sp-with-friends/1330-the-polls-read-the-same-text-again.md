# 1330. The page's polls read the same text again seven times a second and wrote styles that had not changed

- **Where:** `play/index.html`: the 150 ms poll of the game's state, the party's spoken line, the signature of the social window,
  the touch question.
- **Ticket:** OT3-3022. **Severity:** low: main-thread time on slow machines, nothing visible.
- **Who:** everybody online. In the live build.

## What

The poll that runs seven times a second parsed the party finder, the follow prompt, the trade and the place of the compass each
time, and set three values on the page's root whether or not they had changed. The party's line for screen readers parsed the
downed panel and the party frame again although neither had changed. The social window joined all its lists into one long text
each time only to see that nothing was new. The touch check made a new media query four times a second.

## Fix

The last answer is kept with its text and given again until the text is another one; a style is written when its value is new; the
lists are compared one by one instead of joined; one media query is kept.

## Proof

`server/test/pagecost1328.test.ts`: a hundred asks for the same text parse once, a changed one is parsed, a value is written only
when it is new, and the poll goes through these helpers. The page tests that quote the poll (`topclear`, `keyroute`) follow it.

Measured in Chromium with the processor slowed six times, plain play, no engine: the poll 4.7 -> 2.9 ms per second of play, the
touch check 2.7 -> 1.9.

**Left as it is:** with the social window open, a list of players that changes is drawn anew as a whole: 27 to 52 ms per second of
play at a sixth of the speed, one piece up to 140 ms, and 42 to 67 ms per second of layout. Mending that means drawing only the
rows that changed, in a window with buttons under the finger (finding 1710): not before a release.

Page only: no change to the engine, the peer or the server.
