# 1637: after the simulator dropped out, a full world was one place short for two minutes

- **Where:** `server/src/net/connection.ts`, where the ticket for coming back is put aside.
- **What:** the place of a player who dropped is kept for two minutes (finding 1257). The simulator and the operator's bots never count as
  players, but their ticket held a place all the same.
- **Seen:** in a bench with 256 logins and a limit of 256 the last one was told "The world is full", number 1 in line.
- **Who:** the 256th player, for up to two minutes after a simulator restart. **Severity:** low.
- **Fix (OT3-2894, server rebuild):** their ticket holds no place.
- **Proof:** `server/test/worldline.test.ts`, test 1637 (fails without the change).
