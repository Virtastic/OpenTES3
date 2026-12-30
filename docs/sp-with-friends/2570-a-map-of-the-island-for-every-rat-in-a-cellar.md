# 2570: the simulator built a path map of the whole outdoors for every size of creature in a cellar

- **Where:** sim peer; `mwworld/scene.cpp` (`addObject`, `unloadCell`, `removeObjectFromScene`), `mwworld/worldimp.cpp` (`scaleObject`, `moveObject`, the player's own body). **Ticket:** OT3-2900.
- **What, 1:** the navigator keeps one mesh of the outdoors for every size of body in its count: up to 2048 tiles, about 7 MB by the ticket's estimate, and the time to build them. Since
  finding [1751](1751-the-water-of-a-cave-lay-over-the-island.md) a room the simulator only holds is not in the navmesh, and nothing is planned over the mesh there. The creatures in such a room were counted all
  the same, each by its own size. The sizes of one tile are built one after another, so they also held up the mesh the people outdoors do walk by.
- **What, 2 (found on the way):** outdoors everybody is counted with one size, in a room with their own. Whoever walked from one loaded place into another (every player and follower at a door) was
  taken out of the count later by the size of the new place. Somebody who came out of a room took one off the outdoors that they had never added; whoever went in left one behind for good. Should the count of the outdoors reach nought
  too early, its whole mesh is thrown away and built again while people walk by it.
- **What a player notices:** 1: people outdoors begin to walk round things later while friends are in dungeons. 2: rarely anything: it takes many more ways out than there are people outdoors.
- **How much:** by reading, not measured. **Severity:** low.
- **Mend:** a body in a room that is not in the mesh is not counted; the size a body was counted with is kept on its physics body and that one is taken out; it is counted anew when it changes places
  (`World::updateNavigatorAgent`, `MWMP::countAgent`). On a page and in the single-player game every place is in the mesh, so people and creatures are counted by the same sizes as before. The player's own body was
  counted once, where the game began, and stayed so; it is now counted by the place it is in, like everybody else.
- **Proof:** `agentcount2570.test.ts` (the count compiled on its own and run, and the old way of counting run beside it, which must fail; the callers by their text). Not built, not played.
- **To see in a running game:** the number of meshes on a simulator that holds several dungeons, before and after; people outdoors walk as before.
- **Needs:** engine C++: the peer image, and the engine at its next bake.
