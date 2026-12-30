# 2793: the engine's log lay in the folder the browser stores, and was stored whole every 15 seconds

- **Where:** `openmw/components/debug/debugging.cpp` (`setupLogging`), `play/index.html` (`__mountUserStore`).
- **What:** the engine writes `openmw.log` into the player's settings folder, as on the desktop. In the browser that folder is in the tab's memory, and every 15 s the page stores what has changed in it on the device. The log has
  nearly always changed, so the whole file was written again. Nothing in the page ever reads it; the browser's console and the report to the server have the lines from elsewhere.
- **How much, by reckoning:** 0.3 to 0.45 MB an hour (the simulator's log makes 0.43), so 3 to 4 MB after eight hours, and 2 to 3 GB written to the device in that time, with a copy on the page's own thread each time. Not measured.
- **Who:** everybody, both games. Each start begins the file anew.
- **Severity:** low to medium: wear and a little work, no loss.
- **Found:** by reading (25 December 2026).
- **Fix (OT3-3798, engine image, not for 1 January):** the browser build opens no log file; the console keeps every line, and the simulator and the desktop keep their file. At the next start the page takes the last log out of the store.
- **Proof:** `server/test/enginelog2793.test.ts`, not run. s2485 prints the size of the file.
