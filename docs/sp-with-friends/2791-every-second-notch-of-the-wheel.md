# 2791: every first or second notch of the mouse wheel did nothing in Firefox, on ChromeOS and with the page zoomed in

- **Where:** `play/index.html` (`WHEELSTEPS`); SDL's `Emscripten_HandleWheel`.
- **What:** scrolling a list, the inventory or the saves, the view from behind, and any action put on the wheel. The wheel turns a notch and nothing happens; the next one works.
- **Who:** both games. Everybody in Firefox and on ChromeOS, and in Chrome, Edge and Brave everybody who has the page zoomed to 110% or more. On Linux Chrome gives one step too many every fifth notch.
- **Severity:** low to medium: nothing is lost, it feels broken.
- **Found:** by reading SDL 2.32.10, Chromium and Firefox (25 December 2026). Not seen on a computer.
- **Root cause:** SDL takes 100 pixels for one step and adds up what is less. A notch is 100 pixels only in Chrome on Windows at 100%.

| browser | one notch | steps before |
|---|---|---|
| Chrome, Edge, Brave on Windows, page at 100% | 100 pixels | 1 |
| the same, page at 125% | 80 pixels | 0.8 |
| Chrome on Linux | 120 pixels | 1.2 |
| ChromeOS | 53 pixels | 0.53 |
| Firefox | 3 lines, but 48 to 57 pixels to a page that does not ask for the unit first; emscripten does not | about 0.5 |

- **Fix (OT3-3745, page only, not for 1 January):** the page looks at the event before SDL. In Firefox asking for the unit is enough: SDL then gets "3 lines", which it knows. Elsewhere `wheelDelta` counts the
  notches, and SDL gets 100 pixels for each. A pinch (Ctrl and the wheel, a whole notch for next to no pixels) is left alone.
- **Touchpads:** where `wheelDelta` is exactly three times the pixels (a Mac, and Firefox everywhere) nothing changes. On Linux and Windows Chrome may work it out from the same tick as the wheel (not checked): then a swipe keeps
  its size on Windows and may run up to about twice as fast on Linux. Only an event that is a whole notch becomes a whole step.
- **Not mended:** a mouse wheel on a Mac in Chrome also has the factor three, so it counts as a touchpad and stays as it was.
- **Left:** zoomed to more than 200% a notch stays a part of a step and adds up as before, and at 50% it is two steps, as before. Where the browser puts several notches into one event, two at 150% and two or three at 200% count as one:
  the same number is one notch of a page zoomed out.
- **Proof:** `server/test/wheelsteps2791.test.ts`, with each browser's own figures; the red control is in it. Not run. To try by hand: Firefox, a long inventory, ten notches; Chrome with a touchpad on Windows and on Linux, a slow and a fast swipe, and a pinch.
