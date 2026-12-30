# Water refraction from a copy of the picture, not from a second drawing (OT3-1529)

January session, 2026-12-25. Read and computed; **nothing measured, no code written.** The step list for a port is in
[`upstream-refraction-rtt-removal.md`](upstream-refraction-rtt-removal.md); where the two differ (its header calls the port obsolete), this note is the newer one.

**Decision:** no code now. First time `?norefr=1`, then wait until the rebuild has measured the gate of its step 1, because this port changes today's cost.
**Port from 1.5 ms a frame saved, for both renderers together. Below 0.8 ms leave it.** In between, the pictures and the low tier decide.

## What is drawn twice today

Refraction is on for low, mid and high, on WebGL2 and WebGPU. A second camera (`Refraction` in `mwrender/water.cpp`) draws everything that
reaches below the surface, with shadows, into a picture of 512 (low) or 1024 (mid, high). It has no distance limit
([`water-refraction-distance.md`](water-refraction-distance.md)).

| tier | merged solid parts drawn again (computed, upper bounds) | main thread at 7 to 9 µs a draw |
|---|---|---|
| low | 45 to 115 | 0.3 to 1.0 ms |
| mid | 67 to 160 | 0.5 to 1.4 ms |
| high | 147 to 304 | 1.0 to 2.7 ms |

Ground and people come on top. The 1.5 to 4 ms of the older note is therefore likely only on high. The mirror is a separate pass and stays.

## What the copy costs

- **WebGL2** copies the depth already, before the see-through things (`transparentpass.cpp`). The colour would be new: a plain blit between textures of one format and size.
- **WebGPU** copies the depth only when a later draw reads it (`Recorder::copyOpaqueDepth`). Every frame with water would copy colour and depth, and each copy ends the render pass and starts it again.
- Upstream makes two copies: before the see-through things, and once more just before the water.
- No multisampling is in the way: the web's scene is drawn with one sample.
- The copy grows with the picture, today's pass has a fixed size. For a built-in card with 50 GB/s (an assumption), one copy of colour and depth takes about 0.7 ms at 1080p and 1.8 ms at 5.5 million pixels, two up to twice that. **On low that may use up the gain.**

## What would look different

- **Things between the eye and the water** are in the copy, so the water must not be bent there: a thin still rim around posts, boats and people.
- **Shore:** wobble, foam and the soft edge need only depth and can stay. The bottom is sharper, most of all on low.
- **See-through things under water** show through the surface. What crosses the surface is drawn twice and cut; browsers have no clip planes, so with our `clipPlane` value.
- **Under water** the view up comes from the same copy. A weapon dipped in water is no longer bent.
- **Fog:** the copied bottom already has the distance fog, today's has not. The water shader must not add it twice.
- **Ripples and rain rings** are worked out in the water shader and stay.
- **The mirror (OT3-1016, OT3-1156)** is untouched but uses the same `clipPlane` value: look at both together.
- **`?dynres`, `?fullres`:** the copy must follow the size of the scene. The line at a lost graphics card (OT3-2107) must name the new target.

## Upstream

OpenMW !5501, merged on 25 August 2026 (`4fad38e10c`), with !5678 and !5691 after it; GPLv3, like the OpenMW code here. No issue was found that names it as a cause;
not every later change was seen.

## Size

- Upstream: 44 files, about +700/-290. On 4 December 17 of them did not apply here; more by now, probably. Estimate: 2 to 4 days.
- `water.cpp`, `transparentpass.cpp`, `postprocessor.cpp`, `water.frag`, two new files (copy, sorting), the shader lists. Engine image only.
- **The WebGPU bridge needs a new kind of copy** (colour), a look ahead for who reads it, and a second split of the pass.
- **Probably less than upstream:** upstream puts an underwater fog into every scene shader. Our water shader tints by depth already, and with both, mid and high would be tinted twice. Without it the scene shaders stay as they are. Pictures must confirm this.

## The rebuild of the WebGPU renderer

No step of it owns water yet. Its lead would also drop the pass and copy the picture, with the see-through things of step 3. The port is not in its way when it
lands before or after the gate measurement, never between its two sides. Its solids are in the picture before the copy; they must be complete by then, and
nothing may take a single scene pass for granted. If the pass stays, drawing its solids from the new lists is the cheapest addition (mid 24 to 34%, computed).

**Not for one renderer only:** C++ and shaders are shared. Both ways would have to be kept, and WebGL2 would look different.

## What `?norefr=1` measures, and what it does not

It takes the second drawing away and puts nothing in its place, so it is the **most** a port can save. It is a measuring switch, not a look:

- **The shore changes.** Everything that needs the depth of the bottom goes: wobble, foam, the soft edge, light patterns on the floor, colour by depth. The water is laid over the ground as a half-clear sheet with a hard edge: nearly clear looking down, closed at a flat angle.
- The water's own shader is cheaper without all that, so **the card's time overstates the saving**. The main thread's does not suffer from it.
- The sheet writes no depth, so on mid and high the effects over the picture see the bottom and not the surface.

So it settles time only. How a port would look takes pictures of a port.
