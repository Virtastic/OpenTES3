# Light in rooms: light that comes back from the walls (OT3-2591)

> **Copied from the branch `ot3-fan-b7-bounce` (`47f80cfd7`) by pass 347, so that the top 10 can be read in one place. The solver is written there; nothing in the engine uses it.** Files and switches named below exist only on that branch, unless they are in this one as well. If the branch is merged, its version of this note wins.

For after Christmas 2026, on the held branch `ot3-fan-b7-bounce`. **Never run in the engine.** What exists is the solver
(`openmw/components/sceneutil/roombounce.hpp`) with a host test; nothing includes it yet. The rest belongs to the new WebGPU
path ([`../webgpu-engine/PLAN.md`](../webgpu-engine/PLAN.md)): many lights in step 2, this light in step 5. Nothing is planned
for WebGL2 or the old path.

**Wanted:** a torch or a sunny doorway softly lights the wall and the ceiling around it, corners fall off, and the room keeps
its vanilla colour and brightness.

**Choice: a grid of probes per room, worked out on the player's machine from the room's own lamps and walls.** In all seven
rooms measured it is closest to a traced reference, and it is the only way here that knows about walls.

## What we have now

- The room's flat ambient from its record, the same in a corner as in the open.
- `lampamb` (`[Shaders] web lamp ambient`): each lamp adds 0.12 of its colour (0.08 without HDR) to every side of what it
  reaches, whichever way that side faces.

## The ways compared

- **Flat share per lamp:** today's `lampamb`.
- **One weak lamp per lamp:** a second, wide and weak light in the middle of the wall that lamp lights, a sum per
  lamp in the shader. It is not stopped by walls.
- **Probes:** points 64, 96 or 128 units apart (closer in small rooms), filled outward from the lamps and people as far as
  one can get without crossing a wall. Each sends 64 rays and keeps the light that comes back, the way most of it comes from,
  and how open it stands.

Measured on 2026-12-22 on the laptop's CPU, in a host renderer, on the drawn meshes of seven retail rooms. The reference is a
path trace. The number is the rms error of the light that comes back, over the pixels of the views (lower is better; the
engine counts a white light as 1). In brackets: the same with the best single strength for that room.

| room | traced mean | today, 0.12 | weak lamp per lamp | probes |
|---|---|---|---|---|
| Arrille's Tradehouse | .0136 | .0207 (.0102) | .0124 (.0075) | **.0106 (.0048)** |
| Balmora, Guild of Mages | .0068 | .0107 (.0056) | .0058 (.0043) | **.0034 (.0027)** |
| Balmora, Caius Cosades' House | .0093 | .0135 (.0059) | .0057 (.0056) | **.0036 (.0034)** |
| Vivec, Foreign Quarter Canalworks | .0075 | .0080 (.0068) | .0069 (.0051) | **.0028 (.0028)** |
| Addamasartus (cave) | .0084 | .0207 (.0084) | .0110 (.0076) | **.0034 (.0028)** |
| Arkngthand, Hall of Centrifuge | .0187 | .0481 (.0185) | .0167 (.0167) | **.0089 (.0083)** |
| Samarys Ancestral Tomb | .0072 | .0104 (.0071) | .0058 (.0049) | **.0025 (.0021)** |

The probes' best strength is 0.8 to 1.2 in six rooms and 0.63 in Arrille's, where they come out too bright. Today's
share wants 0.23 to 0.70 of its strength, the weak lamp 0.58 to 1.02.

## What it costs

| | value | |
|---|---|---|
| time to fill, one thread, native code, busy machine | 0.1 s (Caius) to 1.2 s (Vivec); cave 2.8 s; Dwemer hall 6.6 s | measured |
| the same in the browser | slower; not known | - |
| probes | 338 to 4,172; the Dwemer hall stops at the limit of 6,000 | measured |
| graphics memory | two small 3D textures, at most 48 x 48 x 16 at 8 bytes: 0.6 MB; none on low | computed |
| shader | two 3D texture reads and about twenty sums a pixel, no loop | computed |
| frame time | not known: no GPU was used | - |
| start-up time and download | nothing at boot, nothing to download | by design |

- The room must be filled in slices off the main thread, nearest first, and fade in. `fill(count)` works in slices of any size,
  and the test holds that the result is the same to the last bit.
- A hall over the limit is not finished today: its last places, and those behind walls, stay empty and keep the flat ambient.
  It needs wider steps. This is open.
- Nothing worked out from the game's files is stored, sent or committed.

## How strong

True to the lamps, this light is small: a mean of 0.007 to 0.019 beside a room ambient of 0.04 to 0.26. So it is a matter of
taste, and pictures from the engine have to decide. The solver takes two numbers: the share of the room's ambient that the
lamps' own light takes over, and the most it may be strengthened.

- Whatever they are, `balance()` keeps the room's mean light at its record: the test holds it within 2% on made-up rooms, from
  no lamp to a full one. Corners get darker and open walls a little lighter.
- In the host pictures of the Guild of Mages, with a share of 0.35 and at most 8 times, the limit of 8 is reached. The wall
  and arch around the blue lantern glow softly, close to the traced picture at the same strength. In Arrille's
  (5.6 times) the wall behind the candles is warmer and the corners deeper, and the mood is the same. Only these two rooms
  were looked at, in small host pictures without the game's own tone mapping. That is a bold setting;
  start the first engine pictures at 4 times.

## In the new engine

- **Many lights (step 2), first with today's picture:** a grid of 16 x 9 x 24 cells a view, filled by one compute pass from the
  frame's lights, no depth needed. Counted from the retail cells over 24 views a place: today a pixel in Vivec's
  outdoor cell 3,-10 is offered 22.8 lamps on average and is reached by next to none; with the grid the mean is 1.3 or less in five
  of the six places and 2.0 in the sixth, and never more than 7.
- **`lampLight()` finds its cell from the view position, not from the pixel**, because the ground on low calls it for a vertex
  ([`ground-in-one-pass.md`] on `ot3-fan-b7-groundblend`). It takes world and view position, normal, ground normal, colour,
  roughness, wetness and a wrap width, and reads no surface textures.
- **The wrap width is for skin**, applied per lamp: `max((dot(normal, toLamp) + wrap) / (1 + wrap), 0)`. Everything else passes 0,
  which is exactly today's `max(dot, 0)` (`lib/light/util.glsl`). The sun's term takes the same parameter, so a face is lit
  by one rule. Highlights and the two-sided light on leaves stay without it.
- **`roomLight()` (step 5)** reads the two 3D textures and gives back the ambient. `sample()` in the solver is the same sum on
  the host, for its test.
- A lamp whose light is in the probes must not add `lampamb` as well. Carried torches keep `lampamb`, for they move.
- **Sunny doorways and windows are not in the solver yet.** They are to be handed in as further lights, from the window list
  of OT3-2476.
- **Doors and moved furniture:** the walls are taken as the room is entered; what moves later changes nothing. Open.
- **Low:** no probes. Its cheap form is what it has, `lampamb`.
- **Switch:** page switch and `[fx]` entry come with the engine part, off by default.

## For the path that is live now (a note only)

`lampamb` at 0.12 has more error than at 0.08 in all seven rooms, and the best value is 0.03 to 0.05 in six of them and 0.08 in
the Vivec canalworks. A lower value costs nothing and needs no
rebake, but it was chosen by eye for its warmth, so this is a question for pictures, not a fault.

## Proof

`wasm-build/roombounce-hosttest`, run by `server/test/roombounce.test.ts`, on made-up rooms: the ray tree against every
triangle; the wall by a lamp and the ceiling over it brighter, the lamp's and the wall's colours kept; corners darker; no
steps along a walk; a dark room beside a lit one stays dark; nothing filled outside through a hole; furniture counted once;
the room's mean brightness.
