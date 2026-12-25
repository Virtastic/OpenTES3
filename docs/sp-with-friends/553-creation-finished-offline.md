# 553: a creation finished with the link down, then a reload, stored a blank template as the character

- **Where:** page `play/index.html` (the creation watcher, rebootIntoWorld), client Lua `global.lua` (chargenTick).
- **What:** the opening runs on the player's own engine, so it can end while the connection is down. The page took the engine's word for it (`chargenDone`) and dropped its new-game marker (`mpnew`). If the page was then reloaded, or rebooted itself for a fresh sign-in ticket, before the connection was back, it booted past the opening for a character id the server had never seen finish. That engine says "creation is over" on its first frame, and what the server then stored was the engine's blank template: no race, class, sign or name, for good.
- **Who:** a new player whose link or server is down as they leave the census office, and who reloads while it is. Narrow, and not seen in the live log.
- **Severity:** medium (rare, but the character is lost and looks finished).
- **Fix:** the marker goes only once the engine has reported the end of creation on a joined session (`chargenReported`, set where ChargenComplete is sent). Until then a reload is a creation again.
- **Left:** a link that is dead but not yet noticed still counts as joined, so a reload in those seconds is not covered. The creation itself is lost in this case (the server never saw it).
- **Proof:** read from the code and pinned by play-front-door.test.ts (three tests failed first); not played. Engine image (page and client Lua). OT3-1976.
