# 076: the item recharge observer ignored hours rested, waited or travelled

- **Where:** `server/src/core/playerstate.ts` `observeItemRestore` (OT3-322, observe only).
- **What:** a charge rise is explained by natural recharge. This observer allowed it for wall time since the last report only. The stale/fresh judge (`naturalChargeSince`, OT3-968/973) also counts the hours the server moved the character's clock (rest, wait, jail, travel: `restHoursTotal`, 120 s of recharge per hour). An enchanted item refilled over a night's rest was logged `state.item_restore_unexplained` and counted on an honest player.
- **Reproduce:** use up a ring's charge, rest 8 hours, and the next inventory report shows the refill.
- **Who:** anyone who rests or travels with a used enchanted item. **Severity:** low (observe mode; it adds noise to moderation figures and would refuse honest players under enforce).
- **Root cause:** the two charge checks used different allowances.
- **Fix:** the observer records `restHoursTotal` at each report and adds the hours rested since then at `REAL_S_PER_REST_HOUR`, as the judge does. OT3-1511.
- **Proof:** `itemrestore.test.ts` "OT3-1511" fails on the old code and passes now. Peer (tier2) rebuild only.
- **Open:** lead (c), a ring charge claimed 16.1 and kept at 14.2, was logged by the stale/fresh judge, not by this observer. It is not explained yet.
