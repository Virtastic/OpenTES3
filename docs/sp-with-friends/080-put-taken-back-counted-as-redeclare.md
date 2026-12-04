# 080: An honest put or drop taken back is counted as a redeclare when the declaration overtakes the take

- **Where:** `server/src/core/departures.ts` (`judge`, `overtaken`, `sweep`), `server/src/server.ts`
  (`debitInventory`, `valueMoved`) (OT3-1522).
- **What:** a put into a container (or a drop) is a server-executed departure (OT3-513). Its way
  back, a take or a pickup, is a request that runs on the cell's lane. The client's 2 s
  PlayerInventory declaration can reach the server first (takesinflight.ts, OT3-886 "the other
  order"). The declaration's gain had an outstanding departure and nothing server-seen behind it
  yet, so observe logged `item.redeclared` at once.
- **Evidence (live, lead (a): the 5 `item.redeclared` warns, 12-01 to 12-03):**
  - steel dai-katana, 12-01 18:05, basis none. A new character took it from a lighthouse
    container, equipped it, unequipped it, and put it in a barrel (peer "avatar sheds" at
    18:05:29, right after that barrel's seed ask). The redeclare came 23 s later, and the
    katana was equipped again a second after that. This is the overtaken take. **A false alarm.**
  - common_shirt_01, 12-02, basis none, on a character created 20 min earlier, 30 s after a
    reconnect. A put or drop of the starting shirt, then taken back the same way. **False alarm
    (most likely).** Finding 074's drop that was picked up again before its ack would also
    produce this line.
  - misc_com_bucket_01 (departed 2, client_credit), misc_soulgem_petty (client_credit), gold_001
    (1 coin, gold_hint): each has an honest basis and fits the same race. The log cannot prove
    what happened in these three.
  - None of the five looks like a dupe.
- **Who / severity (low):** in observe it only inflates the count that decides OT3-421's move
  to enforce. In enforce it would refuse the gain and flag the account. The take that lands later
  still credits the doc, so no item is lost, but the flag would be false.
- **Fix (unbaked, peer):** in observe, the part of a redeclare that a drop/put departure covers is
  held for `OVERTAKE_MS` (30 s, the take-in-flight window). If a take or pickup lands on the gain
  the declaration already stored (`spendDeclaredAhead` > 0), `departures.overtaken` withdraws it
  (`opentes3_item_redeclare_withdrawn_total`). If none lands, the held part is counted late
  (`late: true`). Shutdown counts whatever is still held. Trade departures are still counted at
  once (a trade's receive is server-executed and cannot lag), and enforce is unchanged.
- **Proof:** `server/test/redeclareovertake.test.ts`, 4 tests (it fails on the old code). The
  cheat-bot, trade-credit, departures-restart and trade-integrity tests and tsc all pass.

## Lead (b): the 12-01 17:00-18:00 refusal burst (findings 066/069)
The fixes (5c55ec763/14792c07d for 066; ded6bc9e6, 77b7cc2de, 3d5a8c2ba and 4dfe8790c for
069/OT3-1103) are ancestors of bada13b86, which is live as engine aff207e17a53. The live world log
runs from 11-17 to 12-04. The last `contain.put_refused` is at 12-01 18:xx, the last
`world.confiscated_refused` at 12-01 17:xx, and the last `phase.refused` at 12-01 18:04. **There
are none after that, so no new finding.**
