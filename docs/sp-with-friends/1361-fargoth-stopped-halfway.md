# 1361: Fargoth stopped halfway to his stump: the seventh order in a minute was dropped

| | |
|---|---|
| Area | quests, scripted scenes |
| Severity | high: the script waits for good, for a player alone too |
| Who | whoever follows a scripted walk with short legs (`MS_Lookout`) |
| Ticket | OT3-2504 |

**Where.** `server/src/core/scriptorders.ts`, `MAX_PER_REF_KIND_PER_MIN`.

**What.** The server took at most six AI orders a minute from one player for one NPC. `lookoutScript` gives two for each leg:
stand still, and three seconds later the next walk. Its legs around the shore take five to ten seconds at a walk. One of the
walks was the seventh order; it was dropped, and the script already waited for him to arrive.

**How to reproduce.** Follow Fargoth from the lighthouse past the shore. `world.script_order_dropped why=rate` in the server log.

**First mend, not enough (see the end).** Thirty AI orders a minute for one NPC. The bound of sixty orders a minute for one player stands.

**Proof.** `server/test/scriptorders.test.ts`, "finding 1361": the script's seven legs at their own distances and an NPC's
walking pace. Without the fix a leg does not reach the peer. The pace is computed, not measured in the game. `s2156` judges
it in a browser; its run is at the end.

Needs a server rebuild.

**Played with the first mend: red** (24 December, s2156 on 65b8c54f, which has the fix; script classes on, two strangers): both Fargoths stopped at the shore, the
third of seven places. The server dropped their orders (`world.script_order_dropped`, `why=rate`, `rc-65b8c54f/n0walk-on-s2156-server.log`, 06:35:30 for one
player, five in 0.1 s and another 3 s later for the other). By reading: an order to stand still carries the place where he stands, which
differs in every frame while he still moves, so each one counted as new until the limit was reached. VERDICT 1361 FAIL (`n0walk-on.out` line 135). s184 ends at the third place, so its PASS says nothing about this.
The same morning a player **alone** had five orders for him dropped (s2220, 06:49:55, `n0again2-on-server1.log`); there he went on all the same. In s2218 one player
alone came to 28 orders in a minute, by the simulator's log, two short of the limit.

**Second mend** (63f55d636, server): the place in an order to stand still no longer counts, so its repeats are one order; and a repeated order to stand still is never answered "he is there" (a repeated order to walk still is, finding 1475).
`fargothpause1361.test.ts`. **Played** (24 December, 06:54 UTC, s2156 on 65b8c54f with this mend laid over it): both strangers' Fargoths went to all seven places and home,
no order dropped, VERDICT 1360 and 1361 PASS (`n0watch-on.out` lines 132 and 133). The same on the release head 36aaf16f6 (16:13 UTC, `rc-36aaf16f/z0watch-on.out` 83 and 84).

**Open, for January:** a walk that is said only once and falls into a full minute is still dropped, and its script then waits for good. No run has shown it with the
second mend. Rolf (`trackerScript`, s2066) lost 38 orders for the rate in the run that passed on 65b8c54f, before this mend; the cause is probably the same, and it was not played with the mend.
