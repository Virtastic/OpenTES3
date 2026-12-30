# 2625: the Imperfect killed before he was awake, and the door behind him stays shut for good

- **Where:** `server/tools/scan-quests.mjs` (`deadCountGate`, new reason `dead-gate`): the class of `SothaImperfectDoor` in `script-classes.json`.
- **Seen:** not in a run; found by reading (OT3-3551).
- **What a player sees:** in the Dome of the Imperfect they strike or shoot him while he is still waking up (8 s). He dies, and the door to Sotha Sil
  goes on saying that it does not budge while the Imperfect lives. For them he is dead, and the Clockwork City has no other way on or out.
- **Who:** anybody, alone too, with the script classes on, until somebody has killed him once after he was awake. That kill raises the world's count,
  which is kept, and the door then opens for everybody, also past an Imperfect who still lives. **Severity:** high: Tribunal's main quest stops.
- **Live and Christmas:** live (8093645c) has the script classes off, the page runs the door and it is right. The Christmas release (40fbfa0f6) has them on.
- **Root cause:** his own Fight is 0 until his script sets it to 100, so a blow before that begins a private fight. A death in one counts for
  the characters who own it; the world has lost nobody, and the simulator is told so (OT3-549). The door's script was world class: it ran on the
  simulator, whose `GetDeadCount` is the world's count. Finding [164](164-ignatius-bots-world-tally.md) had called that right, because he is a shared actor;
  he is one only when he is awake. s2031 waits until he is, on purpose, so it could not see this.
- **Fix:** something that is used, asks for a kill, and then only says a line or opens, is client class: the page of whoever uses it asks their own
  count. In the retail files the rule finds this one door.

## Who can pass now

| Who | The door |
|---|---|
| Whoever kills him, in a private fight or in everybody's | opens: both kinds are in the character's own count |
| A friend of the party beside the killer | opens: they share the kill, and the count |
| A stranger who comes later | has to kill him. He stands for them at once after a private fight, and after 2 game hours (4 real minutes) after one in everybody's world, as since [694](694-imperfect-door-strangers-kill.md): that rule reads what the door asks for, not where its script runs |
| A friend who was elsewhere as he fell (killed and back at the entry), or away from the keyboard | beside the leader they are shown the leader's world, where he is dead, and the door is shut for them. As soon as the leader has gone on through it, they see their own world: he stands, or stands up within the 4 minutes, and is theirs to kill, alone. That is [693](693-away-member-loses-boss.md) as it is by design, and as live has it. With the world's count they could walk through |
| Characters who killed him before this fix | opens: the own count has been kept for every credited kill since OT3-51 and is sent at each login |
| Characters who went through before this fix without a kill of their own | are past the door. Should they come back to the Dome, he stands for them and can be killed |
| Characters who are stuck at the door already | opens at the first login after the fix: their kill is in their own count. Nothing has to be repaired |

- **The shrine in Koal Cave** (the other one of 694) is not affected: its script reads the player's journal and pack, so it was client class all the time and
  asks the pilgrim's own count.
- **Not a mend:** letting private deaths raise the world's count. It would open the door to everybody after the first one.
- **Until this is in:** one kill of the Imperfect after he is awake, by anybody, opens the door for all, and it stays open over restarts.
- **Proof:** `server/test/questscan.test.ts` and `server/test/deathgate694.test.ts`, the cases "finding 2625". Not run, not played. The rule was counted over the
  three retail files with a small copy of it in Python: one match. For a scenario: s2031 without the wait before the first blow.
- **Needs:** a server image with new phase tables. No engine bake.
