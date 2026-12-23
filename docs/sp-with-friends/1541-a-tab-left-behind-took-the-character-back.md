# 1541: a tab left behind took the character back when the graphics card was lost

- **Where:** `play/index.html`, `__omwGpuReload`.
- **Who:** whoever opened their character in a second tab and left the first one standing. **Severity:** medium, rare.
- **Ticket:** OT3-2908. Found by reading the page as a whole.

## What the player sees

The old tab says that this character was opened in another tab. The laptop sleeps, or the driver starts again, and every tab
loses the graphics card. The old tab reloads itself, signs in with a fresh ticket and takes the character. The tab that was
played in now says the character was opened elsewhere.

## Cause

The reload after a lost card never looked whether the page still had a session. The panel of an ended session stays in the page
and the engine behind it is only stopped, so the loss is still reported. The live release does the same with both renderers.
Finding 407 closed the same harm on the way of the resume token.

## Fix

No reload by itself while the panel of an ended session stands there. Its own buttons still work.

## Proof

`server/test/modalgpu1541.test.ts` runs the page's code in a made-up browser, with WebGPU, with WebGL 2 only and with WebGPU
only: the old tab reloaded before, and stays now. A tab that plays still comes back. Not run with the game itself.
