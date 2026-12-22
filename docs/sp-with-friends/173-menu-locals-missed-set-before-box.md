# 173: the menu-wait scanner missed the cave-ins, whose "asked" value is set before the box (OT3-1647)

- **Where:** `server/tools/scan-quests.mjs menuLocals` (finding 171's menu-locals.json). It read
  only the three lines AFTER a MessageBox with buttons, and only an `if ( x == v )` wait block.
- **What:** 45 of the 48 retail SCPT records that poll GetButtonPressed were found (Morrowind,
  Tribunal and Bloodmoon: 84 GetButtonPressed calls in 48 scripts; finding 172's "94" is not
  reproducible from the masters and was most likely a count of call sites). Missed:
  `cavein_script` (`set state to 1` on the line before `MessageBox "Place satchel charge?"`; the two
  Bamz-Amschend cave-ins, c:24371:1 and c:23923:1), `MessageTest` and `playScript` (the wait is an
  `elseif ( questionAsked == 1 )` block).
- **Who / severity:** medium. Finding 172's client no longer files a mid-box value, but a character
  whose old client already filed cave-in state 1 had it replayed at every entry: the cave-in never
  asked again (the satchel charge could not be placed). Without a table row, 171's replay filter
  could not drop it.
- **Fix:** the lines before the box are read too (up to 3, never across an if/elseif/else/endif),
  and an `elseif` head counts as a wait block. All 48 retail scripts are found; menu-locals.json has
  136 refs. Same values as before for the other 45 (shrines 10/20 or 2, messageOn 1, controlvar 1,
  speech 11, scrollState 10/2/5, chargen ring 5, Mazed Band 2).
- **Proof:** `server/test/menuwaits.test.ts`: a synthetic cave-in and an elseif wait (fail before),
  and on retail data a check that no GetButtonPressed script is left with no menu-wait value (fails
  before: cavein_script, messagetest, playscript). 4/4; questscan and quests 78/78; tsc clean.
- **Ships with:** a peer rebuild with phase tables.
