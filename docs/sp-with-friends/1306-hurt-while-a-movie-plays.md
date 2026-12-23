# 1306: the character could be killed while its player watched a story movie

- **Where:** `core/storymovie.ts` and `core/protection.ts` (server), `OpPlayBink` and `NetManager::movieStarted` (page),
  `avatars.lua` `movieProtect` and `avatar.lua` `mpAvatarDowned` kind `protect` (sim peer).
- **What the player sees:** the movie of the werewolf's change starts, outdoors at nightfall. When it ends they are
  half dead, or lie dead: the world went on, and something found them. Twelve story movies have this.
- **Who:** anyone at one of these movies with an enemy near. **Severity:** high, but rare: most of the places are quiet.
- **Root cause:** the original stops the world while a movie plays. Here only the page stands still.
- **Decision:** the maintainer, 2026-12-22: nothing hurts a character while a story movie plays for them.
- **Fix:** the page says that a script started a movie. The server decides, and uses the protection a revive has: no
  blow, spell, arrest or player reaches them, no new fight picks them, a running one on them ends. Health is held
  where it was, so poison and drowning take nothing. The body strikes nobody. Nothing is shown on the screen.
- **When it holds:** only for the movies below, only out of combat (no blow given or taken for the usual few seconds),
  for two minutes at most. It is over with the first word from the page after the movie, or when the page closes.

| Movie | Whose |
|---|---|
| `mw_cavern` | in the Cavern of the Incarnate, before `A2_6_Incarnate` 50 |
| `mw_end` | `C3_DestroyDagoth` 20 to 49 |
| `bm_werewolf1` | a lycanthrope: the first change |
| `bm_werewolf2` | a lycanthrope: every later change, once a night by their own clock |
| `bm_ceremony1`, `bm_bearhunt1`, `bm_frostgiant1` | a lycanthrope, before that dream's stage |
| `bm_ceremony2`, `bm_bearhunt2`, `bm_frostgiant2` | a lycanthrope, at the stage that plays it |
| `bm_wereend` | a lycanthrope after `BM_FrostGiant2` 100, before `BM_WildHunt` 25 |
| `bm_endgame` | `BM_WildHunt` 92 to 99 |

- **No way to be invulnerable:** a page is silent while a movie plays (finding 734), so the first frame of any kind ends
  the protection before it is handled. Whoever is protected cannot move, strike, take or say anything. Each movie counts
  once per character. A page closed in the middle sees the scene again; that is protected too, three times in all.
- **Never protected:** the logos, the intro and the credits (no script starts them), the ring that shows Bloodmoon's
  movies again, and the Ring of Hircine (it plays the nightly movie whenever its wearer likes; `PCWerewolf` is -2 then).
- **Friends** beside them are not protected, and their fights go on. An enemy who loses its target may turn to them.
- **What differs from the original still:** a poison's time runs on during the movie (its harm does not). A drain on
  attributes, magicka or fatigue ends early on the sim peer. Followers of the character are not protected.
  An enemy who was after the character, but had not struck for a few seconds, forgets the fight; one who attacks on sight
  comes again after the movie, one a script had set on them may not.
- **Script classes:** the same on or off. The movies' scripts run on the page either way.
- **Proof:** `storymovie1306.test.ts`: hit during the movie, already in combat, longer than two minutes, skipped, page closed in the
  middle, false claims, friend beside; the list against the three ESMs; one test over the wire, which fails with the
  page's word left out. `movieheld734.test.ts` reads the page's side. Lua runner, the `1306` checks (failed first). `s2134`
  plays it with a stand-in movie file beside a hostile smuggler: VERDICT 1306 PASS on 65b8c54f (12-23, `n0movie-on.out`), the release head still to come. Needs an engine rebake and rebuilds of the
  peer image and the server. The three may go live
  in any order: until all are there, NPCs can hurt the character as before. Plane OT3-2560.
