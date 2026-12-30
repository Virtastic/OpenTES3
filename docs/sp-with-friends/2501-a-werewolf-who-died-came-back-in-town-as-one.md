# 2501: a werewolf who died came back at a temple door in town, still a wolf

- **What the player notices:** they die at night as a werewolf and come back among people. Everybody attacks a wolf, so they die again, and again, until six in the morning, from the second
  time on with half their health. In the original a death loads a save.
- **Who:** every player werewolf who dies between nine in the evening and six. **Severity:** medium. By reading the code; not seen in play.
- **Root cause:** the way back (`server/src/plugins/builtin/respawn.ts`) knows no werewolf, and the form ends by the hour alone.
- **Fix (OT3-2058), behind a switch that is off:** `[rules] wolfDeathEndsNight = true`: as they come back, their own clock goes on to that morning, a quarter past six, and the game's own script
  turns them back. The world's clock, the sky and the friends keep their night.
- **Nobody saw them change:** the script turns them back in front of the temple, after a fade of five seconds. Seen, that made them a known werewolf for good, with a bounty and enemies in
  every town: worse than the night it ended. This one change back has no witnesses (`quietturn.hpp`, as finding [1781](1781-known-werewolf-by-logging-in.md) does for a login). Every other
  change is seen as before. A page that cannot do it does not say so in its hello, and keeps its night.
- **Reloaded, or the line gone, before they have turned back:** the character's record keeps that this one change is the server's doing until they are a man again, and every login until
  then says so too. (Before that a reload in those seconds had made them known for good.) Back only half an hour later or more, it can be night for them again: then the clock goes on once
  more, to that night's morning (or the ring's next hour), before they stand among people.
- **Belongs together with** `[rules] respawnGraceSeconds = 30` (finding 2430, OT3-3342): for some seconds after they stand up they are still a wolf among people, without controls while the
  screen fades. Turn the two on together.
- **Left:** their own clock stays ahead from then on, as after a rest: by up to nine and a quarter hours, under the ring by up to nearly a day.
- **How far:** only forward, and never further than they would have had to wait: to the next morning, at most nine and a quarter hours; under the ring to its hour, mostly less than
  six and a half hours, and nearly a day for whoever is past it (below). With the days away of finding
  [748](748-days-pass-while-logged-out.md) it is the morning of their own calendar.
- **Not moved:** in Hircine's maze, where they come back at its own entrance; while the five hours of "Race Against the Clock" run; when Calvus Horatius' contract would be over at that
  midnight; when `[rules] restClock = "sky"` gives them no clock of their own. There all is as before.
- **The Ring of Hircine** (the maintainer, 24 December): whoever dies as the wolf the ring made is put at the ring's own end, six hours after it was used, not at the
  morning, and `hircineringScript` turns them back, unseen in the same way. It ends as it always does, so the ring can be used again. A page tells the server every
  five seconds how far the ring's script is ([594](594-hircine-ring-relog-wolf-forever.md)).
  - Left alone: a lycanthrope whose ring ends between seven in the evening and six. From nine on they are the curse's wolf, and would turn back and soon into the wolf again
    before the whole town; two hours of the game, four minutes, are the least to get out of it. Also whoever dies while the ring's change is still under way, and whoever used it at six in the evening sharp, whose hour its script never finds.
  - Whoever slept or travelled past the ring's hour is put at the next day's, up to nearly a day on, as they would have to wait for it.
- **As in any morning:** a rented room ends with its day, Corprus goes on by the hours, and whoever has killed nobody that night is hungry until then. A friend who heals them where they lie
  does not end the night.
- **Proof:** `wolfmorning2501.test.ts`: every hour of the night, the script of the game itself, and a death on a real server, and the witnesses (known or not, bounty or none) by the engine's own rule compiled alone; the ring's script of the game itself, used at every half hour of the day; Lua runner "finding 2501" (the clock moves in one step). Not run
  yet on ot3-january. **Not played.**
- **Needs:** a server rebuild, and an engine rebake (an older page is left as it was).
