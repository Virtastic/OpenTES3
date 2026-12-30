# 3867: in rain the roofs kept nothing dry on WebGL2, and the browser refused the draws

- **Where:** any place outdoors in rain, snow or a storm, on a page that runs WebGL2 with the mid or high tier. Not on WebGPU.
- **What the player sees:** rain falls through roofs and awnings, as before January. The look that keeps it out (`shelter`,
  OT3-1148) does nothing there, and the ground crowns and the far rain that lean on its map do not know a roof either.
- **How it was found:** the final run of engine bb504125cf22, 29 December: s170 passed all its steps in a thunderstorm and
  was failed for refused draws: "Active draw buffers with missing fragment shader outputs", 256 times. Once before, s2009
  on WebGL2 on 28 December, 51 times.
- **Severity:** low (a new look that is missing on the fallback renderer; nothing else is lost). New in the January build;
  the live game does not have the look.

## Cause

The map of the roofs is drawn by a camera with a depth texture and no colour. OSG gives such a camera a colour target of its
own unless it is told not to. The program of the map (`depthclipped.frag`) writes no colour, and WebGL2 refuses a draw whose
program leaves an active colour target unwritten. So the map stayed empty. The map is drawn about twice a second, not every
frame, which is why the page's second look a frame later found nothing refused.

The camera of the sun's shadows has the setting already (`setImplicitBufferAttachmentMask(0, 0)`).

## Fix

`SceneUtil::depthAlone` (components/sceneutil/rendertargets.hpp), called when the map's camera is switched on. It does
nothing on a WebGPU page: nothing was refused there, and its picture stays as it was tested. Engine rebuild.

## Proof

- `server/test/shelter1148.test.ts`, "finding 3867"; syntax gate with g++ and clang.
- Before (engine bb504125cf22, WebGL2, s2009 `shelter`): refused draws on the page with the look on, none on the page with
  it off, which proves the cause.
- After (engine 057b1744557b, 29 December, s2009 `shelter-rain`), counted over three stills of moving drops, look off -> on:
  WebGL2 in front of the ground 5771 -> 1434, no refused draw, PASS; WebGPU 5780 -> 1680, PASS, as before.
- s2009 `splash-seyda` and `rain-river-day` on WebGL2: no refused draw, rain and rings right in the pictures. The run is
  red for the count of colours in a grey picture alone, with the look on and off; it is as red on WebGPU.
- s170, the run that had found it: PASS on engine 057b1744557b, 29 December, in the final run (40 of 40, s170, s241).
