# 2906: somebody in a fight began a second line over the first

- **Where:** `scripts/mp/actors.lua` (`MP_ActorSay`).
- **What:** a player on a slow laptop said on 25 December that voices have a slight echo and lag.
- **Root cause, proven for the fight voices:** some lines are begun twice. The page's own engine shouts at once when its copy enters a fight over our crime or
  taunt, and as its copy dies. The simulator rolls a line for the same moment, and its line comes a round trip later. `DialogueManager::say` says nothing for
  somebody who is speaking; the relayed line did not ask, so it cut the first short and began anew, mostly another file: a stutter, then the same voice again.
- **Who:** everybody, in fights they began, the more the slower the line. **Severity:** low to medium. Live 927852c2e has it.
- **Fix (OT3-3825):** a rolled line that comes for somebody who is already speaking (or whose line still waits for its file) is not begun. A script's line still
  cuts in, as in the original, and so does the "Thief!" the server asks for.
- **What is not this:** greetings, idle remarks, dialogue and the lines of scripts are begun by one side only (read), so if those sound doubled this is not the cause.
  With script classes switched off a script's line was begun by both sides; they are on.
- **Not proven:** that this is what the player heard. They did not say which voices. The measurement that would tell: which voice it was, or a recording; on a
  page of 10 frames a second the mouth and the sound may also drift, which is the frame rate and is not changed here.
- **Proof:** Lua runner "finding 2906" (red before). s2492 unrun.
- **Needs:** engine (client Lua).
