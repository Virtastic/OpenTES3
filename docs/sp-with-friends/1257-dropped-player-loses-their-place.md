# 1257: in a full world, a dropped connection cost the place

- **Where:** `server/src/net/connection.ts` (the limit), `server/src/core/resume.ts`, new `server/src/core/worldline.ts`.
- **What:** `[server] maxPlayers` was judged at the hello, before the player had said who they are. A player whose
  connection dropped for a second stood behind every newcomer. If the server had not noticed the drop yet, the
  player's own dead session was the one that filled the world, and they were refused because of themselves.
- **Who:** anybody with an unsteady line when the world is full. **Severity:** high on a full night.
- **Fix (OT3-2406):** the limit is judged at the login. A dropped player's place is kept for two minutes (their parked
  resume ticket says so) and newcomers see it as taken; after a server restart the two minutes start again. Replacing
  one's own session takes no new place. Leaving with Exit, or being removed, frees the place at once.
- **Proof:** `worldline.test.ts` (both failed before). Server rebuild only.
