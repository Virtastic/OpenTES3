# 381: the fallback poses swung a friend's copy while a menu was open

- **Where:** `openmw/files/data/scripts/mp/player.lua` `poseFlags` (the client's own poses, sent when
  the peer's avatar stream is missing), `shared.lua` `useBit`.
- **What:** pose bit 3 (use) came straight from `controls.use`. playercontrols leaves it set when a
  menu opens with the attack key held (backlog 263), so on every friend's screen the copy wound up
  and swung for the whole menu (inventory, dialogue, barter). The input tier already masked it.
- **Reproduce:** degraded mode (no peer poses for this player); hold the attack key and open the
  inventory. A friend sees the copy swinging.
- **Who:** friends watching a player in fallback mode. **Severity:** low (visual).
- **Root cause:** two senders, one rule applied to only one of them.
- **Fix:** `shared.useBit(use, inMenu, forced)`; both the input tier and `poseFlags` use it (the
  harness's forced press is kept).
- **Proof:** Lua runner finding 381 block (failed before, passes after: 4475 passed, 0 failed).
  Needs an engine rebake (client Lua). OT3-1761.
