# The quality by what the graphics card needs, not by its name (OT3-1134)

January session, 2026-12-24. Written on `ot3-january`, in no build, **nothing here has run**. Off for everybody.

**In short:** the ticket's own wish, built-in chips no higher than medium's shadows, has been in the page since OT3-1499. What was left are machines whose name says nothing or the wrong thing: a hidden name (Brave), or an old card of its own that is slower than many a built-in chip. Their own clock now decides, for the next start.

## What decides the quality today

| | |
|---|---|
| memory, else processor cores | low, medium or high (`omwDeviceTier`) |
| the name says built-in | shadows 2,048, view 12,288, none of the heavy looks (`omwTierGpuCap`); low on four threads or fewer |
| the name is hidden | view 16,384 and none of the heavy looks, when there is no WebGPU adapter or it is Brave; shadows as the tier has them |
| Apple | what its memory gives |
| Detail Level in Options, `?tier=` | wins over the machine's own |
| the view distance, `?dynres=1` | while one plays; the second is off |

## What is new, `?cardtier=1`

The card's clock (`gpuMs`) gives a mean every 5 s. Sixty of these, five minutes of play over as many visits as it takes, are one judgement; the first minute of a visit, loads and hidden tabs do not count.
It must be slow **twice, at least twelve hours apart**, with two minutes or more of readings from the second time: one evening beside a film or an update is not the card's fault. Not read either: a clock that says more than one and a half times the frame (it counted other work), and a picture the player asked to have drawn larger than the screen.

| step | what the next start gets | when, in 6 of 10 readings |
|---|---|---|
| 1 | what built-in graphics get on this tier | frames over 22 ms, at least 0.8 of that the card's, and more than the engine's |
| 2 | low | the same with frames over 35 ms, on step 1 or on built-in graphics |

- Nothing changes while one plays, and nothing on the screen says so. Options shows "Auto (Low)" after step 2.
- Kept in the browser for 30 days for this card, then judged anew. `?resetcfg=1` forgets it. The card goes by WebGL's name, the same on both renderers.
- Where the browser hides the card (Brave), step 1 comes on top of what is taken away there already. `?fullres=1` is not for a card held back.
- High picked by hand, or Auto again after it, says "from the next start" while the card is held back: the same name is another picture then. And the browser killing the tab twice drops a player's choice only when the memory is too small for it, not because of the card.
- **Never judged:** a quality picked in Options or in the address; Apple's chips (their clock counts frames that overlap: 18 to 20 ms at a steady 60 frames a second); a browser without a clock (Firefox): there "the engine is idle" also fits a browser that shows 30 frames a second to save the battery.
- Telemetry: ` cardTier=<step>/<slow>/<readings>`, `0>1` once decided. The `[tier]` line ends in ` card=1`.

## Whose picture changes, once it is on

People on medium or high whose card needs more than 22 ms for most of five minutes. They lose what built-in graphics do not have: shadows of 4,096, the view past 12,288, god rays, bloom, HDR, ambient occlusion, generated surface maps. On step 2 they get low. Those pictures exist: s2005 `laptop`, and the low sets.

## In which order it is switched on

First a server that knows the name, then `[fx] on = ["cardtier"]` in its config. An older January build refuses to start with a name it does not know; the Christmas release only warns.

## What a run has to show

1. A machine with built-in graphics, or an old card: play ten minutes with `?cardtier=1`, read `cardTier=`, start again, compare `gpuMs`.
2. That no fast machine is ever judged: a week of `gpuMs`, `frameMs` and `fps` from the Christmas build says how many would be, before anybody gets it.

## Doubts

- Another program that uses the card on two days, or a laptop that is always too hot for full speed, looks like a slow card. It then has a month of the plainer picture, unless the player picks a quality.
- One judgement for all window sizes: a laptop that is slow only on a large screen beside it is judged by where it is played most.
- A browser without a clock gets nothing from this.
