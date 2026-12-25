# 221: A smith's repair window held open over two minutes: later repairs were judged unexplained

| | |
|---|---|
| Category | services (repair), item states, anti-cheat false positive |
| Severity | medium: a paid repair can be lost (the record keeps the worn condition) and the honest claim is noted |
| Who | anyone who repairs several items one by one at a smith, compares prices, or waits on a friend with the Repair window open for more than 2 minutes |
| Status | fixed (server; OT3-1713) |
| Ticket | OT3-1713 (child of OT3-1063) |

## What happens

The client reports a smith's repair window once, when it opens (`global.lua mpBarterOpen` ->
`ServiceOpen mode=MerchantRepair`). `playerstate.ts smithRepairSeen` took that as the cause of a
condition rise for `SERVICE_MS` = 120 s from the opening only. The item-state judge
(`stalestates.ts`, both the fresh and stale modes, and the drop path `dropRaiseCauses`) then
treats a later repair in the same window as having no cause: the record keeps the worn condition
(the gold is gone, the repair comes undone at the next relog, the peer's avatar stays worn) and the
claim is counted as an anomaly.

## Reproduce

Open a smith's Repair window, wait 2.5 minutes (or repair items slowly), repair a damaged weapon,
close, relog: the weapon is back to its old condition; `opentes3_item_state_stale_total` counts it.

## Fix

`ServiceOpen` now records the NPC the player is talking to (`player.lastTalkKey`). The cause holds
for 120 s as before, and beyond that for as long as the server still holds that conversation for
the player (`quests.isDialogueHolder`, via `setRepairTalkProbe` in server.ts): released at the
window's close, the goodbye, or `DIALOGUE_IDLE_MS` of silence. Gold must still have gone.

Test: `server/test/repairwindow.test.ts` (fails before). Server only: peer image rebuild, no engine rebake.
