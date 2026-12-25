# 2024: the whole journal and every global variable read again every second

- **Where:** `quests.lua` `freshTopicEntries`, `topicSet`, `diffGlobals` (browser, global script), once a second in one frame.
- **What:** each answer ever heard in the journal's topics tab was read and a text made of its topic and its id; the engine's list of
  known topics became a new set of lower-case names; the name of each global variable was put into lower case three times. Nearly
  always nothing had changed. The first two grow with the career.
- **Cost, measured** natively in Lua 5.1 on the laptop (busy; a model of a late character: 250 topics asked about with 4 answers each,
  400 known, 900 variables; the engine's own time is not in it):

  | look | before | now |
  |---|---|---|
  | topics | 3.1 to 3.5 ms, 1331 calls into the engine | 0.7 to 1.4 ms, 516 calls |
  | variables | 1.7 to 2.0 ms | 0.6 to 0.7 ms |

- **Who:** everybody, more the longer they have played. **Severity:** medium on slow machines; no wrong behaviour.
- **Fix (OT3-3156):** a topic with as many answers as at the last look is not read. `ClearInfoActor` takes an answer out, and with a
  new one in the same second the number is the same: every tenth look also asks for the newest one. The set of topics is made only
  when the engine's list or the journal has grown. The names of the variables are kept.
- **What may differ:** an answer that replaced another within one second is said up to ten seconds later than before.
- **Proof:** `wasm-build/lua-tests/lumps.lua`: 3000 random looks (answers come and are taken out) say each answer once; topics learned
  and variables written are said within two looks, once; a thousand old answers are not read again, and a quiet second makes few names.
  The old scripts fail the last two. Not played, not measured in a browser.
- **Ships with:** the engine image (client Lua).
