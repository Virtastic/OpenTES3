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

**Fix.** Thirty AI orders a minute for one NPC. The bound of sixty orders a minute for one player stands.

**Proof.** `server/test/scriptorders.test.ts`, "finding 1361": the script's seven legs at their own distances and an NPC's
walking pace. Without the fix a leg does not reach the peer. The pace is computed, not measured in the game. `s2156` judges
it in a browser; unrun.

Needs a server rebuild.
