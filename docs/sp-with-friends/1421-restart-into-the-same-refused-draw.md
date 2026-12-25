# 1421. A bad draw kept from the frame before would restart WebGPU into the same fault and end on WebGL2

- **Where:** `play/index.html` (`gpuBroken`, `selectRenderer`).
- **Who is affected:** anybody on WebGPU, if a kept draw ever names something that is gone. Found by reading, never seen.
- **Severity:** medium (black or frozen picture, then the slower renderer for the visit).
- **Ticket:** OT3-2629.

## Cause

A kept draw that the engine itself refuses is drawn in full at once, in the same frame. One that the engine takes for
good and the browser refuses comes again in every frame, and each time the browser throws the whole frame away. After 30
such errors in 10 s the page starts WebGPU anew (finding 1311), with kept draws on again; the second burst sends the tab
to WebGL2.

## Fix

After a burst of refused frames (`gpu-errors`) the tab starts WebGPU with every draw in full, and stays so until it is
closed, the game has a new version or the player picks a renderer. If kept draws were the cause, the second start holds;
if not, the second burst goes to WebGL2 as before. The log line ends in "every draw in full". A lost card, a hang, too
little memory or a pipeline that cannot be built leaves kept draws on: they have nothing to do with it.

## Proof

`gpuladder.test.ts` failed first. No browser.

Page only.
