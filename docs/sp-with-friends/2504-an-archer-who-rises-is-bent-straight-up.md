# 2504: an archer who rises in the air is bent straight up on every other screen

- **Where:** `openmw/files/data/scripts/mp/puppet.lua` (`onUpdate`), `openmw/apps/openmw/mwrender/npcanimation.cpp` and `creatureanimation.cpp`. OT3-3331, from [`a-party-seen-by-its-members.md`](../graphics-overhaul/a-party-seen-by-its-members.md) (pass 356).
- **What the player sees:** a friend levitates or swims up or down with a bow, a crossbow or a throwing weapon in the hand. While they draw and shoot, their upper body leans the way they move, not the way they aim: 89 degrees when they go straight up.
- **How to reproduce:** two players; one levitates straight up and shoots at something level with them, the other watches.
- **Who:** everybody who sees them. The arrow itself flies as aimed. **Severity:** low, rare.
- **Cause:** one number for two things. A copy that flies is moved along its pitch, so `puppet.lua` holds it at the pitch of its way (finding [380](380-flying-puppet-flat-steering.md)). The lean of an archer's copy (OT3-2705) reads the same pitch.
- **Fix:** with the order that moves the copy goes the pitch its player looks by (`mp.puppetControls`, last value), and the lean asks for that one (`mwmp/puppets.cpp` `leanPitch`). It is said with every order, so nothing of it is left once the copy stands on the ground, and a body that is no copy never has one. How the copy moves is unchanged.
- **Proof:** the Lua runner (`otherplayers.lua`, "OT3-3331") and `server/test/archerlook3331.test.ts`, which compiles the functions of `puppets.cpp`. Not run yet. **Not played: unproven.**
- **Needs:** an engine rebake (client Lua and C++).
