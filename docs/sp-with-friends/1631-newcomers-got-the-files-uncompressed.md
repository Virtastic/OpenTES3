# 1631: when a few new players came at the same moment, the rest got the big game files uncompressed

- **Where:** `server/src/net/mwdata-routes.ts` (OT3-523's compression of the three content files).
- **What:** a first visit loads `Morrowind.esm`, `Tribunal.esm` and `Bloodmoon.esm` compressed: 36 MB instead of 94. The server compressed
  them anew for every visitor, in at most eight places, and a place was held for as long as that visitor's download took. One
  visitor needs three. From the third at the same time on, files went out raw.
- **Measured** (20 newcomers at once at 25 Mbit/s each, the retail files, on a busy laptop):

| | raw answers | each loads | until the last has all three | processor time |
|---|---|---|---|---|
| before | 52 of 60 | 86 to 88 MB | 77 s | 45 to 50 s |
| now | 0 of 60 | 35 MB | 30 s | 5 s |

- **Who:** every new player in the first hour of a release, and the line of the server they share. **Severity:** high for that hour.
  The live version has it.
- **Fix (OT3-2806, server rebuild):** the gateway compresses each of the three once when it starts, one after the other, and keeps the result
  in memory (36 MB). Everybody is served from that. A content file of a mod is made ready at its first request. Until a copy is
  ready the old way stays, so nobody waits for it longer than 5 s (the page gives a silent request up after 12).
- **Proof:** `server/test/mwdatarush1630.test.ts` (failed on the old code), `mwdata-serve.test.ts` as before.
