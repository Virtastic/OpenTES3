# 1873: news about more than 32 players in one simulator report was thrown away

- **Where:** `server/src/core/playerstate.ts` (`handleAvatarEffectsBatch`).
- **What:** what the world does to players (a disease from a bite, a hostile Paralyze or Burden, a friend's cure, the gain of an
  Absorb) comes from the simulator in one report, with an entry for each player who has news. With more than 32 entries the
  whole report was ignored, without a line in the log. The simulator says a thing once.
- **Who:** nobody in an ordinary hour: the looks at each player are spread over the second (finding 614), so it takes more than 32
  players with news in one frame, for instance after a stall of the simulator in a big fight. The live cap goes from 30 to
  256 with the next release. **Severity:** low.
- **Cause:** the limit for one player's effects was also used for the number of players.
- **Fix (OT3-3017):** its own limit, 1024 entries.
- **Proof:** `server/test/effectsofmany1873.test.ts` (failed before). Server rebuild only. No scenario has run.

## Every list between the simulator and the server that grows with the players

Looked through on 2026-12-23. "Reached at" is calculated from the limit; bytes and values per entry were measured with the encoder.

| message or list | limit | reached at | in a world of 100 / 200 | state |
|---|---|---|---|---|
| `AvatarEffectsBatch`, players with news | 32 entries, now 1024 | 33 with news in one frame | hitch of 0.35 s / 0.2 s, if all have news | fixed here |
| `AvatarItemStatesBatch`, every stack of every pack | 256 KB, 65,536 values; now 16 MB, 2,000,000, and split at 1,500 stacks | 48 packs of 100 stacks | hitch of 1 s / 0.5 s | [1875](1875-the-packs-of-a-crowd-in-one-message.md) |
| `AvatarStatsBatch`, the bars of all (186 bytes, 37 values each) | the same | 1,409 players | 19 KB / 37 KB | no danger |
| avatar poses (0x0105), two entries a player | 255 entries, the rest left out | 128 moving players | not / yes | no effect: with `clientAuthority` (the default) the server does not read them |
| actor poses (0x0200) | 255 a message, sent in several | never | | mended earlier (#271) |
| poses of others to one player (0x0101) | 255 a message | 256 others in view | no / no | no danger at a cap of 256 |
| `ActorSnapshot`, the actors of one cell (389 bytes each) | the same | 670 actors in one cell | grows with actors, not players; at most 16 copies a cell | no danger |
| `ActorDeath` hitters | 1024 | never | | mended by 513 |
| `PeerKnockout` hitters, *alarmed about*, *also fighting* | 32 | 33 at one actor | yes / yes, in a crowd at one actor | [1876](1876-lists-of-players-kept-for-one-actor.md) |
| calm for this one | 64 | 65 at one actor | yes / yes, if all have the same quest | 1876 |
| phases of a summon | 32 | 33 phases in one cell | yes / yes, in a town | 1876 |
| private copies in a cell (`MAX_VARIANTS_PER_CELL`) | 16, 8 for walks | 17 private fights in one cell | yes / yes | on purpose: the cost of the bodies; the next fight is refused a copy |
| stacks in one container | 512 | not by players | a chest many people fill | the 513th kind of thing is refused |
| `PeerScriptRuns` | 512, sent in parts of 500 | never | | no danger |
| server to simulator, unread bytes | 1 MB, now 256 MB | about 100 sheets and packs of 10 KB | possible at its start / likely | [1877](1877-the-simulator-reads-behind.md) |
