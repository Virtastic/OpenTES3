# 578: a player standing in front of a door, a chest or a merchant took the click, and it did nothing

- **Where:** `quests.lua` `onNpcActivate`, `global.lua` `puppetActivatedFn` and `mpActivateBehind` (new), `player.lua`
  `MP_PuppetActivated`, `shared.lua` `pressBehind` (new).
- **What:** somebody stands in the doorway or at the counter. You aim at the door or the merchant, press Activate, and
  nothing happens, as often as you try, until they move or you find another angle.
- **Who:** everybody in a busy shop, and friends who walk close together. **Severity:** medium.
- **Reproduce:** a friend stands between you and a door, within reach of it; aim at the door through them and press
  Activate.
- **Root cause:** the crosshair takes the nearest thing. Activate on a player's body is refused on purpose, since
  there is nobody to talk to in it, and the press ended there.
- **Fix (OT3-2057):** after that refusal the player script looks along the crosshair once more without the players'
  bodies, as far as an ordinary click reaches, and a door, a person, a creature, a container or an activator there is
  activated by the engine's own path, with its locks and scripts. A press on a downed player still starts to revive
  them. Items are left out: the name under the crosshair is the friend's, so nobody would see that the bowl behind
  them belongs to someone.
- **Traffic:** none; both messages stay inside the page. The HUD is unchanged.
- **Proof:** Lua runner "finding 578" (nine checks failed first): the target, the reach in first and third person, a wall
  and thin air behind, an item, a body and a thing that is gone. The ray itself is the engine's and was stubbed.
  Not seen in a browser. Needs an engine rebake.
- **Left:** the reach does not count Telekinesis. The pale figure of a player from another phase (`ghosts.lua`)
  is refused in another handler and still takes the click.
