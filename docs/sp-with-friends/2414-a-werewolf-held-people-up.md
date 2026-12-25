# 2414: whoever a werewolf clicked on stood still for three seconds

- **Where:** `openmw/files/data/scripts/mp/quests.lua` (`onNpcActivate`, `onCreatureActivate`); the game's own refusal: `Npc::activate`, `Creature::activate`.
- **What:** a werewolf cannot talk to anybody: the game growls and says so. But the page asked the server for the conversation first. It was granted, no
  window came, and the person was held in place until the page let go again, three seconds later. That holds for somebody running away too, and it could be repeated.
- **How to reproduce:** as a werewolf click somebody who walks or flees and is not fighting you.
- **Who:** every werewolf, and whoever watches. **Severity:** low, nothing is lost. **Live:** yes, in 8093645c, by reading its code.
- **Fix (OT3-3394):** a werewolf's click goes straight to the game, which refuses it. The server is not asked.
- **Who still talks:** the game never lets a werewolf talk by a click. Three people of Bloodmoon speak to one by themselves (`ForceGreeting` with
  `AllowWerewolfForceGreeting`: Carius, Dulk, Heart-Fang); that way does not go through the click and is as before. The form is read from the
  game at the click, so somebody who has just turned back is served at once.
- **Proof:** Lua runner, "finding 2414": it fails without the fix. The refusal and the three seconds were read in the code. No game ran.
- **Needs:** engine rebuild (client Lua).
- **The other refused clicks, by reading:** somebody paralysed, knocked down, dead or in a menu does not get as far as the page's scripts
  (`Player::activate`). Too heavy a load, or an owner, does not make the game refuse. A chest, a plant or a body clicked by a werewolf
  has its contents written down and nothing taken. A lever's script runs for a werewolf as in the original. A locked or trapped door is
  only noted as used, which allows a jump and moves nobody. Loose things are finding 2413, and things whose own script keeps the click 2411 and 2412.
