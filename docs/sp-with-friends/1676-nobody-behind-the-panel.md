# 1676: behind a panel that waits for the player, the character stood in the online world with nobody there

- **Where:** `play/index.html` (`omwGpuOverlay`, `onAbort`, the frame pump's "The game engine crashed").
- **What:** these panels stop the engine for good, but the page kept its WebSocket. The server only looks for the answers to its
  pings (`server/src/net/ws.ts`), and those come from the browser itself, not from the game. `[limits] afkKickMin` is 0 by
  default. So the character stayed in the world for as long as the panel stood: enemies went on attacking, a friend saw them standing
  there, their trade and conversation stayed taken, and every message for them piled up in the page's memory.
- **How to reproduce:** lose the graphics card a fifth time within ten minutes (finding 1313: "the game waits here"), or crash
  the engine, in a fight, and go for a coffee.
- **Who:** online players whose game stopped on such a panel. A lost card that comes back by itself had it for the 2 to 10 s until
  the reload. The live build 8093645c has it. How often is not known: the log does not say when a panel was shown.
  **Severity:** high for those it hits (death, and the loss that goes with it), rare.
- **Fix (OT3-2887, page only):** the page closes the socket when the engine stops for good. To the server that is a closed tab: the
  place is held for a rejoin (five minutes; after that the page asks for a new ticket), a trade is held for its grace, a body
  that was just hurt stays its 15 s (OT3-278). What was already sent still arrives, and the kept steps (finding 405) are sent at
  the rejoin. The server's `conn.close` line now names it: code 4001, "graphics card lost", "engine crashed" or "engine aborted".
  Nothing dials again behind the panel: only the engine's Lua opens the socket, after 12 s without a word, and it runs in engine
  frames, of which there are none after the hang-up. (An engine that aborted between two frames would have gone on running.) A
  socket opened all the same is closed at once.
- **Proof:** `server/test/hangup1676.test.ts` (all four failed first). The server's side was run against a real
  server without a game: closed with 4001, the same tab resumes its character, whether the close or the resume arrives first and
  also while the old connection is still open; a friend stays in. The code itself is only logged.
- **Left:** with `?clientlog=0` the page does not know the socket, and nothing changes there.
