# 350: per-player rate buckets leaked one entry per session

- **Where:** `server/src/core/worldstate.ts` (`actorSpawnsBy`, `placesBy`, `positionClaimsBy`,
  `travelClaimsBy`, `confiscations`), `server/src/core/pvp-consent.ts` (`duelDeaths`),
  `server/src/phase/escort.ts` (`told`).
- **What:** these maps are keyed by the session player id and were never cleared when the player
  left. Each session that touched one stayed in memory until the 16-bit id wrapped (65535
  sessions), and a recycled id inherited a stranger's rate window (or a duel-death waiver).
- **Reproduce:** `server/test/playerleak.test.ts`: 200 sessions fill the buckets and leave; before
  the fix every map still held 200 entries, after it 0.
- **Who:** the server over long uptimes with many players; a new session on a recycled id.
- **Severity:** low (bounded by the id wrap, a few MB at worst).
- **Fix (OT3-1750):** `authorityReleaseEverything` (the disconnect path) drops the five buckets;
  `PvpConsent.end` drops the duel mark; the escort refusal notice prunes stale entries past 256.
  Server only: no engine rebake, no peer rebuild.
- **Checked and fine at scale:** position fan-out has distance interest with a nearest-K floor and
  encode-once (`movement.ts`, `fanout.ts`); a slow socket's lossy streams coalesce latest-wins
  (`connection.ts`), so one slow client does not grow a queue; client-log buckets are bounded.
