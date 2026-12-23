# 1667: battle music and cries of pain began late the first time

- **Where:** `play/index.html`, what is fetched behind the boot's data. Page only. **Ticket:** OT3-2934.
- **Why a sound stopped the picture at all** (live build): `say` and the music open their file on the main thread, and a read of a file that is not
  in memory waits for the file worker. A voice is one file of 18 KB (half of them; the longest 0.6 MB), read whole. A track is read in pieces of
  2 MB: the first, and the last too, because the decoder looks at the end of the file for a title when the start has none.
- **In the release build none does** ([920](920-voice-line-freezes-the-game.md), [921](921-battle-music-freezes-the-fight.md)). Followed from the engine's open to the read:

  | what is heard | how it starts | does the picture stop? |
  |---|---|---|
  | greetings, idle chatter, hits, taunts, a merchant in a new town: 6,264 lines of the dialogue | `say`, asks the page first | no: late by one download, the subtitle at once |
  | Azura, the ghosts and other speeches by script: 194 lines | the same `say` | no; `SayDone` waits with it |
  | explore and battle music, a script's music | `advanceMusic`, asks the page first | no: what plays goes on until all of the new track is here |
  | effects and creatures (601 sound records, none of them a voice file) | read when first played | **yes**, unless fetched ahead: 926 and 1768 do, all but the werewolf's |
  | a track's later pieces | in memory when it starts | only if thrown out meanwhile: then a read from the device |

- **What was left:** they began late. A cry came a download after the blow (live about 0.5 s). A battle track waits for the whole file, so on a slow line
  it began seconds into the fight, and a short fight had none. No list named either; explore music is fetched since long.
- **Who:** everybody, the first time on a device. **Severity:** medium (no stop).
- **Fix (OT3-2934):** in idle time, behind the creatures' voices (those do stop the game), the cries of all peoples: 298 files, 2.4 MB. Then the battle
  music, one piece at a time, behind everything else. Both go to the device's store, not into memory. Nothing on a Save-Data line or without a store.
- **What it costs:** one download per device: 2.4 MB and the eight battle tracks. **Their size is not known here** (no music in the test data; the seven explore
  tracks are 18 MB).
- **Left late, on purpose:** greetings (63 MB, 3,089 files) and taunts (4.5 MB). The subtitle is there at once, and most are heard once.
- **Proof:** `server/test/effectsoundsfirst.test.ts`, "finding 1667", with the retail file names; failed before. Not run in the game. After the release
  `sfsSoon=files/ms` in the page's log says how many sounds waited and for how long.
