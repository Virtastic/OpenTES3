# 581: the first click played every sound since the boot at once

- **Where:** `play/index.html`, the AudioContext tracker; emscripten's `AL.scheduleSourceAudio`.
- **What:** a browser may hold audio until the player clicks or presses a key. The audio clock then stands still and
  every sound the engine starts is queued on that one instant. The first click played all of them together: shouts,
  blows and steps from the whole load, then silence.
- **Who:** a page the browser gives no sound to before a click: a reload, a restored tab, a stricter setting. Chrome
  usually lets a page opened from the chooser play at once. **Severity:** medium.
- **Fix (OT3-1918):** the page keeps each sound started while the clock stands, with the time it would be over. Just
  before the clock runs, those already over are cut off. Loops and sounds that would still be sounding are kept. The
  engine still counts the others out, so nothing waits on them.
- **Proof:** `loadingquiet.test.ts`, failing before. Page only. One browser run each, with the first click 25
  seconds after the start, did not show the difference: only two sounds had started, and both pages were equally loud
  after the click.
