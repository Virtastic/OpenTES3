# 1913: An archer who stood still and raised the bow was drawn aiming where they aimed before

- **Where:** `openmw/files/data/scripts/mp/player.lua` (when a pose is sent), `shared.lua` (`poseChanged`, `leavesGround`).
- **What:** a page sends its player's pose when the place, the heading or the posture changes. The look up or down was not asked. The engine draws a bow, a crossbow and
  a throwing weapon along it, on copies too (OT3-2705). Somebody who stood and raised the bow to a cliff racer aimed at the ground on every other screen, and the arrow
  flew upward from it. It was put right by their next step or turn.
- **And:** the jump key was said as a jump even when it lifted nobody: in the air, or with more in the pack than one can carry. An overloaded player who
  tried hopped on every other screen.
- **Who:** archers, and everybody who watches them. **Severity:** low (looks only).
- **Live:** yes, in the build that is live (8093645c), by reading.
- **Fix:** while a bow, a crossbow or a throwing weapon is drawn, a look up or down of 0.025 rad (two steps of the wire) is news as a turn is, at the same 15 a second at
  most. Without one nothing is sent for it: a copy shows it for nothing else, and drawing the weapon sends the whole pose. A jump is said when the player stands or
  swims and the engine gives a jump speed, the rule the simulator's stream already had for the ground.
- **The jump key in water and in the air:** the original lifts nobody there (`character.cpp`: swimming, flying, sneaking or a jump speed of 0 set the leap to 0). In water the key
  still goes out as before; the copy swims too and does not leap. Levitating off the ground it no longer goes out.
- **Cost (computed):** a pose is 22 bytes to each watcher, in the batch of that 66 ms step. An archer who aims up and down without turning, with 12 watchers: 15 poses
  a second in, 180 entries or 4 kB a second out. Everybody else: nothing. (The first form, cea51ff9e, asked no weapon: a hundred players looking up and down at once
  were 1,500 poses a second in and 18,000 entries, 400 kB a second, out. Who turns while they look sent those before, too.)
- **Proof:** Lua runner, `otherplayers.lua`, the checks "1913". Not seen in a running game.
- **Needs:** engine rebuild (client Lua). **Ticket:** OT3-2997.
