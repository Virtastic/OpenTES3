# 1320. The cull rebuilt its whole state graph in every frame

- **Where:** `openmw/components/sceneutil/statesetupdater.cpp`, `mwshadowtechnique.cpp`, `lightmanager.cpp`.
- **Who is affected:** everyone in a browser, on every tier and on both renderers, by how much is in view. Only
  frame time; on a laptop with integrated graphics the processor is what limits most slow frames.
- **Severity:** medium.
- **Ticket:** OT3-2413.

## Cause

Four StateSets lie above everything in the world: the fog, the shared uniforms, the sun and the shadows. Each was
one of two objects that take turns by frame. On a desktop that keeps the drawing thread, which is still busy with the
last frame, from reading what is being written for the next one. The web build has no such thread: a frame is drawn
before the next one is updated.

OSG sorts what it draws into a tree keyed by the address of each StateSet. With another object at the top, the whole
tree below was new in every frame and last frame's was freed. The light lists that keep their StateSets for this very
reason (OT3-1513) could not help: they lie further down. WebGPU's kept draws needed two records each, one for either
object.

## Fix

On the web these four keep one object each. The values are the same ones, written at the same moments. The pairs
stay for the desktop, for the clustered lights (their buffers take turns with them), and with
`web stable scene state = false`; `?stablestate=0` does it for one boot.

One pair left anywhere on the way down undoes all of it, so `scenestate1320.test.ts` checks each.

## Proof

`wasm-build/webgpu/tools/stategraph` runs OSG's real cull and the engine's updater on the host, 800 meshes under 40
light lists, 200 frames:

| | nodes made a frame | allocations a frame |
|---|---|---|
| both levels take turns (before) | 842 of 843 | 2488 |
| one level still does | 841 of 843 | 2486 |
| one object each (after) | 0 of 843 | 4 |

Every frame draws the same meshes with the same uniform values. In five runs on a loaded machine that cull took 0.44 to 0.58 of the time it did; it
does nothing but build the tree, so this is no figure for a whole frame.

Not measured in a browser. `s2097` prints `graphMade=<made>/<nodes>`: before, nearly all of them; after, near 0 in a
still view. The profile of 2026-12-01 put the making, cleaning and pruning of the tree at 2.1 to 2.7 ms of a 31.8 ms
frame in a street at noon; that is the most this can save there.

Needs an engine rebake.
