# 1444: calmed by your story, and he struck you all the same

- **Where:** `server/src/core/worldstate.ts` (`privateAiOrder`, the talker's `ActorDisposition`), `server/src/server.ts` (`farCalm`'s record),
  `openmw/apps/openmw/mwmechanics/combat.cpp` (`getFightTerm`).
- **What the player notices:** they bring Saenus Lusius to Gualtierus Spurius in the caverns ("Smugglers", Bloodmoon). Spurius begins to talk, and
  attacks them as soon as the talk is over, or goes for Saenus. After the deal the four smugglers still attack. Krish the riekling attacks whoever
  has just taken his side. Or, if the fight had begun, Spurius is calm for everybody, also for a stranger who came with Gaea.
- **Who:** everybody with the script classes on. **Severity:** high for the one quest (he can be killed over it), medium for the rest.
- **On which engine:** `spuriousScript` runs on the player's page. That page has one Saenus, the player's own copy, so the distance is right,
  and `luciuschosen` is the character's own value. The simulator does not run the script. Its order "stop fighting" ends only the fight with that
  player.
- **Root cause:** "Fight 30" had two ways, both wrong for somebody who attacks on sight (Fight 70 and more). While nobody fought him it was kept
  as that player's view (finding 188): drawn on their screen, unknown to the simulator, whose actor attacks again; the script says it once, so for
  good. While somebody fought him, and when a line of his talk said it, it went to the shared actor.
- **Fix (OT3-2666):** such a calm is the character's own, on their record, in the way finding 620 made for calms from afar: the simulator's actor leaves
  that character and their party alone and stays as he is for all others; it holds after a relog. If he is in a fight with one of them, the
  fight is ended behind the calm. A later "Fight 100" of the same story takes it back. The vampire clans' scripts and the blighted mine
  workers go their own ways and are left out. In the simulator the calm now also covers whoever follows that character.
- **The same fault, repaired with it:** Spurius's four smugglers, Krish, the five spriggans of BM_Trees, Mandas' seven guards
  (HR_MadMilk), Dagoth Uthol's lines.
- **Proof:** `hostilecalm1444.test.ts` on the wire, the script classes on and, for the line, off: calm for the player and the friend, not for the
  stranger; in the middle of the fight; by a line; taken back; without a table row; the mine worker as before. The first four failed while the
  new way was not reached. The engine half is syntax-checked and read only.
- **Played (24 December 2026, s1743, build 65b8c54f plus finding 2213's line, script classes on, two players, passed at the first try):** the
  first player's story calmed Spurius (`world.hostile_calmed`, fight 30) as soon as Saenus stood beside him, about 6 s before the player came near, and
  his four smugglers after the deal (stage 93). None of them struck anybody. The second player, who had chosen Gaea, still found Spurius standing. Both kept their
  stages over a relog. Not shown by it: Saenus was put beside Spurius by a script line and did not walk there. Krish is not in that run:
  he is in s1885, below; s1744, one player after the other, is unrun.
- **Krish and the five spriggans were never calm, for anybody** (s1885 on 65b8c54f, 24 December 2026): the server filed a calm only for somebody whom
  the simulator had said to attack on sight. It says that with the disposition, which only a person has, so no creature's was ever known. Krish's "Fight 30"
  went to the shared one, and the player's own copy, which stands up when he follows them, stood there for 0.3 s with the value of his record (90): when its
  first look for an enemy fell into that time, it struck them, ten times in the run; in two solo runs it did not. The same could happen to Spurius, his four
  and Mandas' seven when a player's script spoke before the simulator had said anything of them. **Fix:** the five scripts that calm somebody hostile by
  record are named in the server (`HOSTILE_BY_RECORD`); their calm is filed at once, and is known to the simulator before the copy stands. The same for a
  friend whose script speaks while the party's copy stands already: it went to that copy only, and once the leader had left, the friend had no calm of their own. Server only; the
  new tests failed without it; not played yet. Not mended: Dagoth Uthol's lines of talk (a creature too, so the calm above does not reach him).
- **Played, first half not shown** (24 December, 08:12, s1885 on 65b8c54f with the fix above laid over it): the calm came 29 ms before the page had said its new cell and was dropped, so nothing was on the record until the relog
  (finding [2462](2462-a-rooms-script-speaks-a-frame-too-early.md), mended by itself). He struck nobody, by luck. When it goes on record beside a copy that stands already, the log now says so too (`world.hostile_calmed` with `copy`).
- **Played, the second visit shown** (24 December, 09:42 UTC, s1885 on 65b8c54f with the server's files up to ad73e9a03): B came back to Krish through the door. His peace was on record 0.2 s later
  (`world.hostile_calmed`, Fight 30, 09:51:40.150), and he struck nobody after that, before the relog or after it. **The first visit was red:** six blows on B from 09:45:31.876 to 09:45:44.226, with no
  calm said at all. That is finding [2463](2463-he-was-never-told-to-be-calm.md), an engine fix this build does not have.
- **Played, both visits** (24 December, 15:06 UTC, s1885 on e3469d9b, script classes on, first try): peace on record at the first visit (14:57:06.170) and at the second (15:04:16.235), and no
  blow on B, before the relog or after it (`rc-e3469d9b/z0peace-on.out` 116).
- **From which stage Krish is calm at all:** `krishScript` says "Fight 30" from `BM_FrostGiant1` 10 on, and "Fight 90" from `BM_FrostGiant2` 10 on if the other quest has not begun. Before either he has his record's 90 and
  strikes anybody, as in the original: no fault.
- **When the calm counts:** the simulator reads it by the name of the actor's record, not from the copy's values. So a copy is calm from its first frame if the calm was there before it, although its own values are laid on
  it only some 0.06 to 0.3 s later.
- **Left:** with the script classes off his script's order is dropped (finding 184), and he strikes through the talk. A character whose script had already said
  its "Fight 30" before this fix does not say it again. Two party friends who chose different partners share the calm: whoever came with Gaea has
  to strike first.
- **Needs:** a server rebuild; for the companion's part a rebuild of the simulator (peer C++).
