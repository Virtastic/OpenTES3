# The s992 black band on the Bitter Coast rock: the mesh read settles half of it

Area: shadows / meshes. Priority: **P1** as part of OT3-1106 (settle "dark to light"); no new ticket needed. Follows
`archive/shadows-night-light-and-band.md` ("its vertex colours were not read"). Read 2026-12-01 (third standing
agent) with `server/tools/scan-meshes.py`'s NIF walker (imported from a scratchpad script, with its colour skip turned
into a read) and a read-only parse of `Morrowind.esm`'s CELL (-2,-7) and LAND records. No data copied or changed.

## The question

`webgl2-region-south.png` (88b3e8a1, cell -2,-7, pose x=-12551 y=-56900 yaw 180, 23:00 Clear) shows a straight band
55-60 px wide across the rock on the left, at scene level 1/255 (output 3,3,3), with 6-7 px stair-steps on both edges,
identical on WebGPU. The archived note left two candidates: (a) a shadow on a part of the rock whose vertex colour is
near black, (b) a gap between two rocks through which dark-painted land shows.

## What the data says

**`meshes\f\terrain_rock_bc_18.nif`** (the rock on the left: ref at (-12300, -56901, 619), rotation (354, 34, 253) deg,
scale 1, 251 units east of the pose):

- Two shapes: `Tri Terrain_rock_BC_18 0` (96 vertices, 174 triangles; the visible rock) and an unnamed 209-vertex,
  90-triangle shape (its collision); bounds 852 x 892 x 564 units. **Neither has a vertex colour array, and the file has
  no `NiVertexColorProperty`.** The engine then uses the material colour: `NiMaterialProperty` ambient (1,1,1), diffuse
  (1,1,1), specular 0, emissive 0, alpha 1. Texture `Tx_BC_rock_03.tga`.
- Normals all unit length, no degenerate triangles, UVs within -2.8..3.4 (tiling). Nothing broken in the mesh.

**Candidate (a) is ruled out:** there is no vertex colour on this rock to be dark.

**`terrain_rock_bc_17`** (190 units north-east, behind the camera at yaw 180): 49 vertices with colours; 12 of them below
0.3 luminance, all in its lowest fifth (z = -204, the base Bethesda paints dark where rock meets ground); one at 0.08.
It is behind the camera, so it is not the band.

**The land under the rock** (LAND -2,-7 `VCLR`): the darkest vertex colour in the whole cell is (50, 50, 31), 19%
luminance; the cell has no vertex below 10%. Around the rock the land alternates (107, 98, 67) and (50, 50, 31) on the
128-unit grid. A 128-unit grid cannot draw a straight band 4-5 units wide (55-60 px at about 13 px per unit), so
**candidate (b) as painted land is ruled out too**; land only matters if a gap shows it, and then it would have the
mesh's straight triangle edges, not texel steps.

**What remains: a shadow, and its occluder is on the light's side.** At 23:00 the night light comes from the
west-south-west at about 54 degrees (archived note). `flora_bc_tree_04` stands 685 units to the west (ref
(-13234, -56958, 759), **scale 2**); its canopy shape `Tri Flora_BC_Tree_04 1` spans +-493 x +-525 units in the mesh,
about +-1000 at scale 2, from about 280 to 2090 units in world z. The rock lies inside the canopy's horizontal reach,
and the light ray from the rock toward the west-south-west passes through the canopy height band. A branch of that
tree (or one of its six hanging moss strips, `Flora_BC_Moss_05..24`, each a long thin quad up to 330 units tall at scale
2) casts a long straight shadow: constant width, texel-stepped edges, exactly the band's shape. That it is darker
than a plain shadow (level 1 instead of 3-5) still needs the light numbers: either the night ambient at that hour is
lower than the archived estimate, or the band sits where the rock also faces away from the light (no diffuse) and the
posterization (OT3-1104) rounds what is left down to level 1.

## How-to (settles it in one s1280 run, no code)

1. OT3-1106's `bitter-rock` place at this pose, hours `nightfall` and `late`, runs A (default) and B (`&noshadow=1`)
   through the `DRAWUP_QUERY` knob. **Prediction from this read:** the band is gone in B.
2. One more run, C: `&objshadow=0` (object shadows off, terrain and actor shadows on). If the band is gone in C too,
   the occluder is an object (the tree), not terrain. That confirms `flora_bc_tree_04`.
3. Read the pixel values in A at the band and on the lit rock beside it, and in B at the same pixels: B's band pixels
   give the rock's own ambient-plus-diffuse level at that point; A/B is the shadow's ratio. If A's band is under 30% of
   B's at the same pixels, the shadow is too dark, and OT3-1146 (night shadow floor) is the fix; if it is about 30-40%,
   the darkness is ambient plus posterization, and OT3-1104 (dither) plus OT3-1110 fix it.
4. If (against this read) the band survives B: shoot the pose at 01:00; then look for a geometry gap between
   `terrain_rock_bc_18` and the land (the rock's base is at z 337, the land at 700-800 around it, so the rock is half
   buried and a gap is unlikely).

**Cost:** three s1280 runs at one place (minutes, already-built images). Nothing to bake.
