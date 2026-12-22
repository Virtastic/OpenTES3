# 734: a tab closed during a story movie could leave the script done and its stage unsaid

- **Where:** `openmw/apps/openmw/mwmp/netmanager.cpp` (`flushOutbound`); the movies: `mwgui/windowmanagerimp.cpp`.
- **What:** a script plays its movie and does everything else in the same frame. In the browser the frames stop until the
  movie is over. Whatever that one frame had sent already stood alone if the tab was closed during the movie:
  - `AzuraEnd` (the end of the main quest): `state` -1, without `C3_DestroyDagoth` 50 and `A1_SleepersAwake` 50. Azura leaves
    and never comes back.
  - `MoonAndStar`: the ring taken, without `A2_6_Incarnate` 50, the Nerevarine faction and the ghosts.
  - `WereChangeScript` / `WereChange2Script`: `dreamcount` raised, without `BM_Ceremony2`, `BM_BearHunt2` or `BM_FrostGiant2` 10:
    from then on only the short dream, and the werewolf's side of Bloodmoon never starts.
- **Who:** everybody. **Severity:** medium: rare (what is polled goes out in that very frame a few times in a hundred at most, and the
  tab must be closed during the movie), but a main quest is lost for good.
- **Root cause:** a journal stage goes out one frame after it is set; script locals, global scripts and the pack are polled and
  can go out in the frame itself. The two were the same moment for everybody but a page that stops right there.
- **Fix (OT3-2470):** nothing leaves the page while a movie is up. What the frame said goes with the stage, in the first frame after
  the movie. A tab closed during it has told nothing: the character is back before the scene, and it plays again.
- **Not chosen:** sending everything before the movie starts. It needs frames of play under a black screen.
- **Proof:** `movieheld734.test.ts` reads the wiring (engine source); C++ syntax gate. **Read, not run:** the harness's game files
  have none of the story movies, so no scenario can show it.
- **Needs:** an engine rebake.

## The rest of the movie question (pass 204)

- **The world goes on** around the character while a movie plays; the original stops it. Nothing protects them from NPCs:
  that is OT3-535 decision 4 (a window is no protection), but a movie is not a window the player opened. Cavern of the Incarnate,
  Akulakhan's Chamber after the Heart and the gate out of Hircine's maze are quiet. The werewolf's change is not: it
  comes at nightfall, wherever they are, in a fight too. Any key or click ends the movie. A question for the maintainer.
- **Friends** see the character stand still.
- **Back in step:** what came in meanwhile waits in the page's queue; above its cap only positions are dropped, which the next
  message corrects (`NetManager::onMessage`). The browser answers the server's pings by itself.
