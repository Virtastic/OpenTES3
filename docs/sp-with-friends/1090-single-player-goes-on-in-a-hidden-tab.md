# 1090: a single-player game went on in a tab nobody looked at

- **Where:** `play/index.html` (the frame pump, `scheduleNext`; `resumeAll` of the sound).
- **What:** a player who changed to another tab, minimised the browser or switched the app on a phone left the game running:
  enemies went on hitting them, time went by, and the music played under whatever they were doing. They came back to a
  dead character. The desktop game stands still and is silent while its window is minimised.
- **How to reproduce:** start any single-player game, meet an enemy, open another tab, wait, come back.
- **Who:** every single player.
- **Severity:** medium to high: a death the player could not see.
- **Root cause:** the engine's own rule (`Engine::frame`, `isWindowVisible`) is off in the browser, because "the
  requestAnimationFrame main loop already stops ticking when the browser tab is hidden". That stopped being true when a
  worker began to pace hidden tabs (OT3-504), which the shared world needs and single player does not.
- **Fix (OT3-2358, page only):** a single-player game in progress gets no more frames while `document.hidden`, and its sound
  is suspended; both come back with the tab. One frame still runs after the tab is hidden, so the engine lets go of
  the held keys. Online nothing changes; a game that is still loading goes on loading in the background, and so does the
  title menu.
- **Proof:** `server/test/sphiddentab.test.ts` (failed first: 200 frames in 200 ticks). In headless Chromium 159 with a real
  second tab in front: 0 frames and a standing sound clock in 20 s, frames and sound again after the return, and the
  quicksave after it is stored.
- **A laptop that sleeps with the game in front:** nothing to fix. The browser gives no frames while it sleeps, and the
  first frame after it counts at most 200 ms (`maxSimulationInterval`, `engine.cpp`).
