# What lies over the whole picture: hit flash, blindness, fades, lightning, brightness (OT3-1065, pass 343)

**Priority: P2** for a way to turn the red flash off (OT3-3070), nothing for the rest. Read on `46ba4f8fb`; the figures are computed from the retail textures and the code. **None of it has been looked at on a screen.** The view of a werewolf is OT3-2665, Night Eye is [`effects-night-eye-light-spell-vision.md`](effects-night-eye-light-spell-vision.md).

## In short

- Everything the original lays over the picture is there, on every tier and on both renderers. No fault found.
- **A player who cannot bear flashes had no way to turn the red flash off** (mended on 25 December, not live: proposal 2). The setting exists (`[GUI] hit fader`), but there is no checkbox for it, and in a browser nobody can edit `settings.cfg`.
- Online the red flash comes twice a second at most, under the three a second that WCAG 2.2 allows. In single player it can pass that.

## What we have

| what | when | how it is drawn | how often |
|---|---|---|---|
| Red flash | a blow, a fall, drowning, burning ground, harmful magic | Bloodmoon's red picture added to the frame, full at once, gone in 0.5 s | online 2 a second at most; single player: each blow starts it again |
| Blindness | the Blind effect | black over the world, as strong as the effect: 100 is quite black. The HUD stays | steady |
| Black | doors, travel, waiting, training, jail | to black and back: 0.5 s and 0.5 s at a door, 1 s and 1 s for travel, 0.2 s for waiting | once each |
| Lightning | thunderstorm | sky, fog, sun and ambient light all jump by up to full white and fall back in 0.25 s | 4 a minute on average |
| Lamps | nearly every room | the light swings between about 0.3 and 0.95 of its strength, 15 steps a second as in the original | below |

- **Code:** `mwgui/windowmanagerimp.cpp` (`activateHitOverlay`, `setBlindness`), `mwgui/screenfader.cpp`, `mwworld/weather.cpp` (`calculateThunder`), `components/sceneutil/lightcontroller.cpp`.
- **Online, the blow lands on the simulator.** `player.lua` shows the flash when the health in its report has fallen, and leaves a running flash alone (finding 430). Hence the two a second.
- **WebGPU:** the flash is the one part of the interface that is added to the picture instead of laid over it. The scene takes that from the state of each draw, so it is right there too (read). Interface draws wait for their pipeline and are never left out, so the first flash of a session is not missing; it may cost one short stop, not measured.
- **Cost:** one or two rectangles over the screen, only while they show. Not measured; no download, a texture of 16 KB.

## For players who cannot bear flashes

**The limit** (WCAG 2.2, 2.3.1): no more than three flashes in one second, or the flashing part is smaller than a quarter of the middle of the view. A flash is a rise and fall in brightness by a tenth of full white, or any change to and from a strong red.

| | brightness | strong red | against the limit |
|---|---|---|---|
| Red flash, dark picture | under a tenth everywhere | **60% of the screen** | online under it (2 a second); **single player over it when more than three blows land in one second** |
| Red flash, dark room | under a tenth everywhere | 11% of the screen | the same, but the red part is small |
| Red flash, by day | 4% of the screen at most | none | under it |
| Lightning | the whole screen | none | under it: four strikes in one second come about once in a million |
| Slow lamps (385 of 676 kinds of lamp, 14,184 placed indoors) | only what stands right by the lamp | none | under it: 1 flash a second, 2.5 at worst |
| Fast lamps (27 kinds, 513 placed indoors) | the same | none | **3 to 4 at worst** on a pale wall right by the lamp: 10 seconds in 600; counts only when that wall fills a quarter of the view |

How the lamps were computed: ten minutes of the game's own rule at 60 pictures a second, for one surface lit by one lamp. Two lamps blur each other, so a room is calmer than the table. This is a calculation, not a medical test.

Without Bloodmoon's file the game would use Morrowind's own picture, which is far stronger (strong red on 76% of a dark room). The server always has Bloodmoon, so online nobody sees it.

## Proposals

1. **Done on 23 December (not yet seen on a screen): the page asks the system (P2, OT3-3070).** When the browser reports `prefers-reduced-motion`, the page writes `hit fader = false` into its defaults. A blow is still heard and still seen in the health bar. Three lines, page only, no bake, no cost; what a player has chosen in Options wins. **Risk:** somebody who only wanted calm menus loses the flash without knowing why. That is why 2 belongs to it.
2. **Written on 25 December (OT3-3070; tests not run, not seen on a screen): a checkbox on the front page**, "Flash the screen red when I am hit", under the two games. It counts for both, is kept in this browser (`opentes3.hitFlash`),
   and is on as before; with 1 the box shows no tick until the player sets one. The game page reads it at its start (`omwFlashLine`), so a change counts from the next start. Page only, no bake, nothing on the HUD.
   Not done: the same checkbox in the game's Options, beside "Subtitles". It needs a text in each language and an engine bake, and the engine would then keep a setting of its own that wins over the front page's.
3. **Calmer lamps and lightning for the same players (P3, idea).** One factor in `LightController` that narrows the swing, one on the strike. A bake; the original's look stays the default.
4. **Not proposed:** a warning at the start, a weaker flash for everybody, or a flash at low health. The look is the original's, and the HUD stays as it is.

**A decision for the maintainer:** whether 1 goes in with the page changes of 24 December (hand in by 08:00 UTC) or waits for 2.

## Brightness

- The slider "Gamma" in Options works in the browser: it goes from 0.1 to 3.0 and acts at once on every tier, in the last pass. Our default is 1.2, the original's is 1.0.
- It changes the world, not the interface (read): maps, windows and the figure in the inventory keep their brightness. So a slider pulled to black can always be pulled back.
- Nothing to do. "Stronger colours by day" (`daycolour`, on since 23 December) takes the paleness out of the 1.2, whatever the slider says.

## To look at

- One hit on a dark evening and one by day, on WebGPU: red at the edges, the world visible through it, nothing black. No picture is booked. Any fight film will do.
