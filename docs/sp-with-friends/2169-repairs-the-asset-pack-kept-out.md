# 2169: see-through stairs and streaked ruins that we had repaired already

- **Where:** `openmw/files/data/meshfixes/meshfixes.yaml`, `openmw/components/vfs/registerarchives.cpp`.
- **What the player sees:** two Hlaalu stair walls that are open from behind (69 places), textures drawn out into streaks on four parts of Daedric ruins (189), a magenta cube under the bubbles in grottoes where the floor does not
  hide it (94), and pairs of faces that flicker in 14 rooms and stairs of Imperial houses (36) and three houses in Raven Rock.
- **Who:** everybody with the asset pack, which is everybody. **Severity:** low: the original has the same faults.
- **How sure:** computed from the files, at the place of each fault. Nobody has looked at them in the game.
- **Root cause:** a repair goes by the hash of the original's file. 262 of the 386 repairs are for a model of which the pack has its own copy, and were skipped.
- **What that hid from players is little:** in 171 of the 262 the pack's copy no longer has the fault, among them all of the 20 plants and tapestries that stand in the world most often. 43 repairs change nothing that a
  player notices, with or without the pack (what one bumps into on leaves), and one could not be judged (`terrain_rock_bm_44`). 47 repairs, on 46 models, are for a fault that is still there. 24 of those models show it: the ones above.
  The other 22: 15 have a crack of less than one unit, five cost one sorted draw more and look right, two miss a texture and stand nowhere.
- **Fix:** those 24 models come from the original's archive even though the pack has them, and our repair works there (`openmw/components/vfs/assetpack.hpp`; `play/streamfs.js` has the same list for what it fetches ahead).
  The player then also walks on the same shape as the simulator has. A mod or a loose file still goes over both. New: for these 24, a player's own archive that is listed
  before the pack wins as well, because the pack no longer has them; for everything else the pack goes over it as before. New repairs for the pack's own copies would have meant
  new face numbers, made and looked at one by one, for shapes that have lost their names there.
- **Costs:** a few more parts to draw at those places (the pack's copies are joined; we join at load too). Not measured. None of them may stand where a new game starts, because the bytes of a start are on a list made
  with the pack; the test checks that.
- **Proof:** `server/test/packmodels3309.test.ts` (not run yet). To look at: the Hlaalu stairs from behind, a Daedric ruin from outside, a grotto with bubbles, each once with `?noassets=1` and once without: they must look alike.
- **Needs:** engine and page. **Ticket:** OT3-3309. **Live:** the same.
