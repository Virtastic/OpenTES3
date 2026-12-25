# 739: every place where one side notes something as done before the other has it (a list, with a verdict each)

Findings 098, 734, 735 and 915 were all of this kind: the record says "done", the page closes, and the thing itself is on
no side. Pass 205 went through the server and the client Lua for the rest. **Read** means read in the code only; a finding
number means a test exists there. None of it was played for this list.

| What | Who notes it first | If the page goes in between | Verdict |
|---|---|---|---|
| Item of a stage, for a friend | server (`creditedItems`) | owed, folded into the pack | fine (098) |
| Item of a stage, for the one who talks | page tells the stage, the pack 0.25 s later | was lost | **737**, fixed |
| Quest item from a body, helper's gold, a plugin's or staff gift | server | owed | fine (735) |
| Gold a line gives the one who talks | page | was lost within 0.25 s | **1382**, fixed to one or two frames; not in the tables |
| Reputation, skill, attribute of a line | page tells the stage first; friends got nothing | was lost | **736**, fixed |
| Spells and cures of a stage (Corprus) | server, with the stage | on the record | fine (109, 987, 1261) |
| Scripts a stage starts | server; the page stores them | replayed | fine (097, 1156) |
| Topics, globals, map marks, faction standing | server, with the stage | told again at the next join | fine, read |
| An open choice | page, kept with the stage | asked again | fine (436) |
| Variables a line sets on its speaker (`MemberVarUpdate`) | page, up to 0.25 s after the stage, not stored | the stage stays, the variable does not | harmless, read; see below |
| Training | gold first, the skill up to 0.75 s later | was lost | **738**, fixed |
| Bought and made spells | fee and book together | both or neither | fine (092) |
| Barter | server settles the close | both or neither | fine (040) |
| Trades, letters | server, both packs in one write | told again from the record | fine, read (673, 1118) |
| Pickups | server gives the object, the item follows | the pickup is undone | fine (915) |
| Potions, enchanted and repaired things | page, stored until the record is made | made again | fine (913) |
| Skill books | page: the skill, then the book, in one tick | both or neither | fine, read |
| Birthsign, race, class | page, before creation ends | on the record | fine, read (553, 1213) |
| First skills and attributes of a new character | "creation done" goes first, the numbers one or two frames later | the character is finished without numbers | open, read; about 0.05 s, once in a character's life. Turning the order round would touch how the server ends the creation (saves, health, the pack's first count), which is the larger risk |
| Bounty, fines, jail | page, stored with its base | replayed, and a paid fine was refused by the next session | **1440**, fixed |
| "Follow me", "wait here", an NPC a line sends somewhere | page, said once | was lost, the stage stayed | **1442**, fixed for a dead line; a reload on a dead line still loses it |
| Where the player went on a dead line (a cell's edge, a door, a paid trip) | page | put back | **1441**, fixed for a dead line; a reload still starts where the server last heard of them |
| What a friend's credit raises, when the line drops and the same page comes back in that second | server | was lost, and gold undid the player's own | **1381**, fixed |

**The speaker's variable.** Eleven stages of Morrowind.esm set one that the tables follow (the Redoran councillors' votes on the
Telvanni monopoly, the wives for the Redoran stronghold, Goldbrand, four gifts). Read in the retail file: the votes and the wives' lines ask
for the variable and not for the journal, so a lost one means that the line can be said again, and no quest stops on it. For the
gifts it only keeps the line from giving twice.

**What the server says once (pass 207, read only).** A guard's arrest is said again by the simulator about every 8 s. A crime's bounty is on the
record and comes with the next join; the expulsion for a crime against a guildmate that goes with it is lost, in the player's favour. A forced greeting
is told again with the cell. Attribute damage is a correction of the page's own number. Open, low and rare: a filled soul gem shows empty on the
page until the next report or a login (the record has the soul); and stolen marks that a trade or a friend's pickup moved in the
dead seconds stay with the giver, because the page's own list replaces the record's when it comes back. A cure would have to know which marks
the page has heard of, and the server only knows which it has sent.

**All of it:** a server killed outright in the same second can still lose what was not yet written.
