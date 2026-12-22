# 921: the game stood still as a fight began, for its music

- **Where:** `mwsound/soundmanagerimp.cpp`: `advanceMusic`, `updateMusic`.
- **What:** a track's first play opened its file with the game stopped, until the first 2 MB were here.
- **Live** (216 h to 2026-12-22): 20 freezes in play, 17.7 s in all, worst 3.3 s; 15 of the 20 were battle tracks, so
  they fell on the first moment of a fight.
- **Who:** everyone, each time a track is new to them (8 battle tracks, 7 explore tracks). **Severity:** medium.
- **Fix (OT3-1657):** what plays goes on until the new track is here, and only then fades out for it. The playlist
  script is told that music plays meanwhile, or it would start another track every frame.

  | | |
  |---|---|
  | the fight is over before its track came | the next track takes its place, the late one never plays |
  | a loaded game, a new game, no playlist left | the waiting track is forgotten |
  | a track that cannot be fetched | skipped; what plays goes on, and the playlist goes on to its next. Asked for again after 5 s at the earliest, so a menu that cannot get its title music does not send a request each frame |
  | a script's `StreamMusic` | keeps its rank over the playlists while it waits |
  | a cell change meanwhile | no effect: nothing about music belongs to a cell |

- **Against the draft** (`v2-music-no-block.diff`): it faded the old track out first, so on a slow line a fight began in
  silence for as long as the track took; and it asked for the file only when the fade had ended.
- **Proof:** `soundwait.test.ts` (the engine's own functions on the host; the cases failed first). s2025 plays a battle
  track when the harness's data folder has music, which it does not today. **Engine rebake;** needs 920.
