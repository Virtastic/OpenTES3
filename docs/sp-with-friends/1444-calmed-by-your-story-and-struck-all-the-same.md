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
  stages over a relog. Not shown by it: Saenus was put beside Spurius by a script line and did not walk there. Krish was not in that run.
- **Krish, played: red, being looked at** (24 December, 07:10 UTC, s1885 on 65b8c54f plus 2213 and 1062, script classes on; the scenario passed, it does not look at this):
  B came back to him at BM_FrostGiant1 75, he spoke, and then he landed ten blows on B in 23 seconds (`n0twice-on-server.log`, 07:18:21 to 07:18:44). The server never
  filed the calm (no `world.hostile_calmed`). By reading, not tested: the script's order came 0.13 s after B was in the room, `calmHostile` gives up while the actor's own
  Fight is not known yet, and the copy made for B two seconds after the talk stood up hostile. Whether it happens to somebody who walks up to him is not known.
- **Left:** with the script classes off his script's order is dropped (finding 184), and he strikes through the talk. A character whose script had already said
  its "Fight 30" before this fix does not say it again. Two party friends who chose different partners share the calm: whoever came with Gaea has
  to strike first.
- **Needs:** a server rebuild; for the companion's part a rebuild of the simulator (peer C++).
