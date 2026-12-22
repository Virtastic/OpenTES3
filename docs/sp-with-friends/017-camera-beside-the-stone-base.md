# 017: In s1300's frames a blurred wall covers the right third of the third-person view at the Seyda Neen spawn

| | |
|---|---|
| Category | camera; harness spawn point; content collision (vanilla meshes) |
| Severity | low: seen in harness frames only; production players do not start or respawn at this spot. A real player who stands where the frames stand sees the same thing, and vanilla OpenMW behaves the same way |
| Who | the harness's two-player scenarios that stay at the `?start=Seyda Neen` spot (s1300, the death and respawn frames), and anyone who stands with the camera along the stone base of the house above Arrille's Tradehouse |
| Status | investigated, not a multiplayer or browser defect; diagnostic added (c8160ad99: the pose mirror gives the camera's position and real distance; engine rebake, client Lua). Proposal below for the scenario owner (OT3-1076) |
| Ticket | OT3-1063 (reported by the coordinator from s1300 on d302fd67) |

## Where

- Frames: `.claude/worktrees/sweep-d302fd67/wasm-build/harness-out/s1300/01-a-1s.png` (Preview camera, pitch 0.55)
  and `05-a-after-respawn.png` (Vanity camera, pitch 0). A died at -12288,-69632,87 and respawned at the same spot.
- That spot is the harness's:
  - the join point. `?start=Seyda Neen` (play/index.html, `--start`) puts a fresh character at the exterior cell's
    centre, -12288,-69632;
  - the respawn point. `wasm-build/mp-harness.mjs` sets `respawnX/Y/Z = -12288/-69632/87` for every managed-peer world.
- Production players come out of chargen at the Census and Excise Office, and production's respawn point is set by
  the operator's config, not by the harness. So the spot itself is a harness matter.

## What the occluder is (from Morrowind.esm and Morrowind.bsa)

- **No tree.** No flora reference lies within 1000 u of the spot in cell -2,-9.
- The spot is at the corner of the **stone base of `ex_common_house_tall_02`** (ref at -12136,-70368,952, rotated
  90°: the house over Arrille's Tradehouse and its platforms).
  - The base's render shape (`Tri Ex_common_house_tall_02 4`, local z -878..-622, world z ~74..330) lies at world
    x -12285..-11773 and y -70246..-69734.
  - Its west face runs north to south 3 u east of the spawn's x. Its north-west corner is about 100 u south of the
    spawn.
- A third-person camera behind a player who faces north (A's yaw is 0) therefore sits a few units WEST of that face,
  which runs parallel to the view. Two consequences:
  - The wall fills the right side of the screen up to its corner: a vertical edge right of centre.
  - At that grazing angle, and magnified, the stone texture is smeared into vertical streaks. That is the "bark" in
    both frames. B's frame 03 shows the same wall from outside, with A's body lying against it.

## Why the camera does not avoid it

- `mwrender/camera.cpp` `updatePosition` is unchanged vanilla OpenMW. It sweeps one 5 u sphere along the ray from
  the focal point to the camera, so a wall parallel to that ray and a few units to one side is never touched.
  Vanilla OpenMW shows the same view anywhere the camera runs along a wall.
- The content adds a second reason: the base has **no collision below world z 240-320**.
  - The mesh's RootCollisionNode has two boxes, starting at local z -713 and -634 (world ~239 and ~318), plus a few
    posts. The stone base is drawn down to world z ~74, so below the boxes it is not solid.
  - So a player can stand partly inside the face (A's body overlaps it in frame 03), and a ray into it would not
    stop the camera either.
  - This is the retail mesh. Vanilla OpenMW and Morrowind load the same collision.

## Not changed, and why

- **The camera.** Keeping a sideways clearance from walls (more casts, or a wider sphere) would change vanilla
  OpenMW's camera for everyone. That is a product call, not a defect fix.
- **The mesh.** `meshfixes.yaml` has no collision fix type. Adding one for a retail collision gap that multiplayer
  did not cause is out of scope here.
- **The harness respawn point.** Every managed-peer death scenario budgets its respawn at that point. Moving it
  changes them all for a cosmetic frame.

## Proposal

- For s1300's frames (OT3-1076, held by another agent): snap both players about 200 u north onto the open shore
  before the duel, or turn A to face east, so the camera does not run along the base.
- The next run's `window.omw.state.pose.cam` now carries `x, y, z` and `dist` (c8160ad99), so a frame can be checked
  against where the camera really stood.

## Proof

- The geometry was read from the retail files with `server/tools/esm-reader.mjs` and `server/tools/mesh-cost.mjs`
  (parseNif, the render and RootCollisionNode shape bounds).
- c8160ad99: Lua runner 3880/0 (the camera's position and distance are read back; a camera that cannot say where it
  is still gives mode, yaw and pitch).
