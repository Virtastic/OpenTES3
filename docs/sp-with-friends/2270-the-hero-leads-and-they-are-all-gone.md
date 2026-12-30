# 2270: a hero who has finished the game leads a beginner, and the people the beginner must talk to are gone

- **Where:** `needsHere` in `server/src/server.ts`, `lend` in `server/src/phase/partyphase.ts`, `talkAhead` / `speakersIn` in `server/src/core/content-table.ts`.
- **What the players notice.** "I have finished it, come along, I will help you." They walk into Ilunibi, and Dagoth Gares, to whom the beginner has to speak, is not there. Caius Cosades's house is empty.
  The same with Neloth, Dratha and Aryon, and with Habasi, Aengoth, Big Helende and Stacey if the hero has killed the thieves' bosses for the Fighters Guild. Nothing says why.
- **Why.** A party that stands together sees its leader's world. In a finished one, whoever left or died in the story is gone. [1802](1802-the-leader-has-killed-them-already.md) mended that (behind a switch) for
  people a quest wants **dead**; [2090](2090-nine-plans-that-stopped-for-old-characters.md) had seen two who are wanted for a **word**.
- **Who:** every party whose leader is further on than a friend. **Severity:** high: it is what friends do first. Nothing is lost for good: in nearly all of these quests the step is there again as soon as the party parts.
- **The way out today:** the party parts, or the beginner leads, or the leader chooses them with Sync Up.

## How often

750 quest plans, each played by a beginner with the same recorded hero (who had finished 370 of 675 quests), on the real server with the retail tables, model pages and a stand-in simulator. Not in a browser.

| How the beginner plays it | stops with `"leader"` (the default) | stops with `"story"` |
|---|---|---|
| alone | 0 | 0 |
| the hero leads | 185 (179 finish after the parting) | 6 (5 finish after the parting) |
| the beginner leads | 0 | 0 |
| the beginner leads, the hero strikes every blow (186 plans with a fight) | 4 | the same 4 |

With `"leader"`, by line: side quests 45, main quest 41, Thieves Guild 32, Telvanni 21, East Empire Company 20, Blades 7, Fighters Guild 6, Morag Tong 5, Redoran 3, Imperial Legion 2, Temple, Hlaalu and Imperial Cult 1 each.
The six that did not finish after the parting with `"leader"` (B4_HeartFire, B4_WarAxe, B4_Robe, BM_SkaalAttack, CO_13, TG_SS_Generosity1) were replayed and read: no real player loses them. The driver goes on after a failed step and
sets up what the later talks need (a werewolf before Korst has spoken, CO_9 left at 10, the locket given away before Stacey has given the gloves); Han-Ammu was persuaded, only not at the plan's last stage.
The six with `"story"` also stop with `"leader"`: B2_AhemmusaKill and B4_WarLoverKill (murders no quest asks for), MS_BattleBots2, BM_BearHunt2, CO_9a, CO_13a.
CO_13a is the one that did not finish after the parting with `"story"`, and did with `"leader"`: the other five Nords never came for the beginner. By reading, that is the model's doing (it lets Toralf come by his talk;
in the game all six come by their own scripts, at stage 10, between 20 and 22 o'clock). It has not been played.

Since then four of these six have been read to the end and mended behind the same switch ([2552](2552-they-only-had-to-take-the-arms.md)); the two murders stay as they are. The table above was not measured again.

Code: `"leader"` on 2270's first commit, `"story"` on its last rule (8a6427979), both on the tip 720ed0a7a; 2206, 2212 and 2200 to 2204 came later and are not in the numbers.

## The mend, OFF by default: `[rules] partyTarget = "story"`

It is a third value of 1802's switch. `"leader"` (the default) and `"needed"` are unchanged. With `"story"` the room is lent to a friend, as after a Sync Up, also while somebody stands there in their world, and not in the leader's,
who has the next word of a quest of theirs, or could begin one with them in the very room they stand in. Turning it on is the maintainer's decision; first it should be played in a real browser (OT3-3432).

| Case | What happens with `"story"` |
|---|---|
| hero leads, the person has left or died for the hero | they stand there for both; the beginner talks and gets the step; when the beginner goes, the room is the hero's own again |
| somebody whom only a quest's stage shows, and the hero never had that quest (Tarvyn Faren, J'Saddha) | the same: the room is the beginner's while they have a word to hear there |
| the hero's own story | unchanged: gone or dead as before, no second kill counted, no step written |
| two beginners at different stages | whoever is in the middle of a quest comes before who could only begin one; then the other. Two who are both in the middle of one: the first in the party's order until they have had their word or leave |
| the hero strikes down the person only the beginner needs | the beginner keeps them; the hero gets no second kill. The dead stays down for two game hours, or until the party has left (this also needs [2271](2271-a-finished-friend-kills-the-one-you-must-talk-to.md)) |
| the beginner leaves the party in the middle of the talk | the talk goes on in the beginner's own world; the hero is back in theirs |
| a stranger in the room | sees their own world, and is told nothing |
| the leader has somebody of their own to see or to kill there whom the beginner no longer has | the room stays the leader's. A death that would only end a quest badly does not count, nor one in a quest that is over (Ragash gra-Shuzgub, whom the hero has brought home) |

- **Whoever falls in a lent room** ([2450](2450-a-friend-killed-the-one-you-must-talk-to.md)): somebody who was dead before the room was lent stands up for the beginner at once, and once. Somebody struck down while the room is the beginner's stays down for two game hours. With `"leader"`
  no room is lent.
- **Murders no quest asks for** are not served: whom the beginner only wants to kill for their own reasons stays gone in the hero's world until they part.
- **A hero who has refused a killing** (Irarak, Merta, Ano Vando) and changes their mind is not lent the room for it; they do it in their own world, without the party.
- **What it does not solve:** while a room is lent, everything in it is the beginner's: doors, chests, other people. The hero can speak with the person too, and what they are offered goes by the hero's own journal, as after a Sync Up.
- **Whom a friend is walking behind** (Uryn Maren, `CO_6a` 40, beside a leader at `CO_6` 70 or later; s2065 on 65b8c54f): the leader's script puts him away, the simulator has no copy to send, and he stands still
  on the friend's screen. Not for good: each leg counts as walked ten minutes after its order. Once the leader has left the place that happens at most once more, then he walks. After a parting with both
  still there it is the same. With `"leader"` this stays so; the way out is to do this walk without the leader in the mine. `urynwalk2270.test.ts` (real server, stand-in simulator).
- **... and whom everybody finds there from the start** (January, OT3-3369): when the leader's story puts such a person away, the friend's next walk order was refused before anybody had written down that a script waits: the script heard
  nothing more, also after the two had parted, until the page was loaded anew. Now that walk waits in the line of [1400](1400-the-ninth-watcher.md). It goes out as soon as the friend sees their own world again (the leader leaves the place, or the party
  parts). If that takes five minutes the script hears "arrived" and goes on, its next legs after ten seconds each, and the newest walk is still made when the two part, for up to an hour. A walk out of the cell is written down for the friend at once.
  Nothing waits for somebody who is dead or gone in the friend's own story too.
  A walk of which the script was told without a step is on no record any more, so if the server is stopped before the two part, the next login puts Rigmor right ([2464](2464-sent-on-by-his-own-script-he-stood-still.md)).
  A following that only rested beside the leader is over with the walk; it would have begun again at the parting, against the walk.
  If he was let go on the other side of a cell's edge, the walk is the one of the cell he stands in, and a walk out of it is written under his home, the hut, in the friend's own story. (Outdoors he carries no mark of whose
  world he is in, so the order was not even refused there: it went to the simulator, which had nobody to send.) If nothing can be written, the walk is off the record once the script was told. Open: a friend who has gone on more than one cell from where the following came to rest. Only a played game shows whether his page's script runs then.
  Whom it can hit, by the game's scripts: of the nine people whose own script sends them walking and asks for the arrival, only Rigmor Halfhand stands there from the start and is put away by a later line (Korst Wind-Eye's, `BM_Draugr` 30).
  So: a friend at `BM_Trial` 105 beside a leader who is past the trial. Uryn, Aldam Berendus and the werewolf's hunter hide themselves, the others are put away by nobody.
  Left as it is: a second switch in the same cell within a second reaches the simulator up to half a second late (finding 2031). If nobody's story had ever put this person away in that cell and the friend's order falls into that half second, he
  still counts as there, and the order goes to the one everybody sees.
  `urynwalk2270.test.ts` and `scriptorders.test.ts`, written, **not run**. Needs a server (peer image) rebuild; no engine rebake.
- **Proof:** `lentroom2270.test.ts` (real server, made-up tables). Fifteen cases, green, with the neighbouring files (1802, 1180, 1470, 1605, 1956, 2097, 2201, 2271, 2450). The neighbours were also run once with `"story"` switched on, 65 cases green. Not played in a browser or against the real simulator.
- **Ships with:** a server (peer image) rebuild; no new table, no engine rebake. OT3-3369.
