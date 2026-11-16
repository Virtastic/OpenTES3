# What's new on play.opentes3.com (17 November 2026)

<!--
  Player-facing release notes for the 2026-11-17 update (the site ran a 2026-11-09 build before
  it). Plain language on purpose: no ticket ids, and nothing about how the server checks players
  (that only helps cheaters). The developer list is the top entry of CHANGELOG.md.
  This is a doc rather than a page under server/web because the gateway serves only a fixed list
  of paths (/, /play, /robots.txt, /sitemap.xml) and a new page would need a router, Caddyfile and
  image change. Paste it into the announcement, or turn it into a page later.
-->

OpenTES3 is one shared Morrowind world that runs in your browser. This update is the biggest one
since the site opened: it reworks how quests, the world and other players fit together, and it
makes the game quicker to start. Thank you for playing and for every bug report so far.

## What's new

### One world, and your own story in it

- **Everyone plays in the same Vvardenfell.** There is one world, `vvardenfell`, always running.
  You meet other players on the roads, in the towns and in the dungeons.
- **Your quests are yours.** When you finish a quest, the changes it makes to the world belong to
  your character. If you kill a quest NPC, he stays dead for you, but players who have not done
  that quest yet still find him alive and can do it themselves. Doors, items and people that a
  quest moves, opens, gives or takes work the same way.
- **Your progress is your own.** Your journal, topics, factions, disposition with NPCs, bounty,
  Great House stronghold and quest rewards are per character. Someone else's choices no longer
  close a quest for you.
- **Story characters come back for others.** A named story character you were allowed to fight
  is back for everyone else after a short while, so one player cannot empty a town's quest-givers.
- **Locks, traps and plants are personal.** A lock you pick or open with a key stays open for
  you. A trap you disarm stays disarmed. A plant you harvest regrows for you after about a month
  of game time.
- **Inn rooms** last one in-game day for you, and you can rent them again.
- **Your map, quick keys and map notes** are kept between sessions.

### Playing together

- **Parties.** Invite friends to a party, see them in a party frame with their health, magicka
  and fatigue, and follow them with a party compass on your screen. When you are near the
  party's leader you see the leader's version of the story, so you can do their quest together.
  Quest credit is shared with party members who are at the stage just before.
- **Group travel.** Party members can follow the leader onto a silt strider, boat or guild guide.
  Each member pays their own fare.
- **Kill credit** counts everyone who fought, including summons and followers.
- **Trading between players.** Ask another player to trade with a small yes/no prompt. The trade
  window holds both offers until you both accept, so nobody can back out halfway.
- **Duels.** Player-versus-player fighting happens only when both players agree to a duel.
- **Arrows and spells from other players** now fly across your screen too.

### Social

- **Friends list** with online status, available even during character creation.
- **Whispers.** Type `/r` or `/reply` to answer the last person who whispered you.
- **Chat bubbles.** What nearby players say appears over their heads for a few seconds.
- **Nameplates** show your party members' level and a mark for friends. Players who are
  invisible, chameleoned or sneaking do not give themselves away with a nameplate.
- **Inspect** a party member from the Social window to see their level, race, class and what
  they are wearing.
- **Display names** you choose or change reach everyone at once, without a reconnect.

### Faster and smoother

- **Smaller first download.** The first start downloads the main game files compressed: about
  36 MB instead of about 94 MB.
- **Faster loading.** The graphics shaders are prepared far faster, so the game reaches the
  world sooner, and the game no longer stutters for a moment at each cell crossing.
- **A clear message when something is slow.** If the game is waiting for data or your connection
  drops, a notice says so and offers a reload, instead of a frozen screen.
- **Leaving the tab in the background** no longer makes the game fall behind when you come back.
- **Busy places stay playable.** The server sends less to each player in crowded areas, and you
  see the 50 nearest players (your party always).
- **Many fixed meshes** from the original game no longer show missing textures.

### Smaller improvements

- **Keys:** **Enter** opens chat, **O** opens the Social window, and **T** is Rest/Wait again,
  as in Morrowind. Shortcuts follow the key's position, so AZERTY and other layouts work.
- **Esc:** the first press releases the mouse (the page says "Mouse released"); press it again
  for the game menu.
- **Gamepads** work in the game and its menus. Chat, the Social window and the page's pop-ups
  still need a keyboard and mouse.
- **Typing in Chinese, Japanese or Korean** in chat works with your input method.
- **Before the download** the page checks your browser and graphics and tells you if the game
  cannot run, instead of failing after the download.
- **Your account:** you can download a copy of your account data or delete your account from the
  account page.
- **Single player** warns you before loading a save whose plugins are in a different order, and
  mod settings survive a reload.

## What changed

- **Resting and waiting are personal.** Resting moves your own clock (your character heals, and
  timed quests and rentals count from your clock), but the sky outside is shared by everyone, so
  the sun does not jump when someone else sleeps. A long rest moves your sky only in whole days.
- **Merchant gold is per character.** Each character sees their own purse for every merchant,
  and it refills every in-game day by your own clock. One player can no longer empty a
  merchant for everyone.
- **Quest items and famous artifacts are bound to you.** Quest items and quest reward artifacts
  (for example the Daedric shrine rewards, Goldbrand, Umbra, Hircine's Ring) cannot be traded,
  dropped or sold. You can still put them in your own chests.
- **Respawning.** When you die you come back at the last town with a temple or chapel whose
  buildings you entered, never under water.
- **Crime follows the character.** Witnesses turn on the criminal only, a bounty stays with the
  character who earned it, and a jail sentence also moves your personal clock on.
- **New accounts are on probation for 24 hours:** you cannot drop items or put them in shared
  containers during that time.
- **Chat is logged** for moderation, whispers included. The chat panel says so.
- **Hold-to-revive** (falling down instead of dying, and friends picking you up) is built but
  switched off for now. We may turn it on later and will say so when we do.
- **Menus do not protect you from monsters.** Opening your inventory, a dialogue or the map, or
  switching to another tab, still keeps other players from sending you trade, party or duel
  requests, but NPCs and creatures can attack you as before. After 10 minutes in a menu you are
  marked away.
- **Your character's name is fixed** once creation is finished.
- **Enchanted and custom items** you make are limited to what the original game allows.
- **Emptied chests stay empty.** Only plants and the containers that refill in the original game
  grow back for you; an ordinary chest you have looted does not.

## Fixed just before release

- **Dropping or storing an item right after you got it** no longer fails with a refusal.
- **Companions follow you indoors** again: a follower you lead through a door arrives inside with
  you, and every player sees it there.
- **Levelled creatures and loot** are rolled for the lowest-level player in the area, including
  the player who just walked in, so a new character no longer meets monsters (or finds treasure)
  meant for someone far stronger.
- **Shops:** an item you buy leaves the shop's stock every time. Before, a quick purchase could
  leave the same item both in your pack and on the shelf.
- **Kill-count quests** (for example clearing a mudcrab nest) work for every player: the
  creatures come back for the next player instead of staying dead for everyone.
- **Kill credit** no longer goes to a bystander that a dying quest NPC happened to swing at.
- **Party invites** reach a friend who is in another copy of a busy area.
- **Bound weapons and armour** stay in your hands for the whole spell, and other players see them.
- **Potions, scrolls, blessings and curses** keep running after you log out and back in, for the
  time they have left.
- **People a quest brings in or sends away** stay that way after you log back in.
- **After a dropped connection,** chests and items you had around you are picked up again instead
  of being placed twice, and chests open normally.
- **Reading a book** that lies on a table or shelf no longer picks it up; use Take in the book
  window to keep it.
- **Skills and attributes above 100** that quest rewards give you are kept.
- **Trading a custom item** (one without an inventory icon) to another player works.
- **The game menu** no longer opens by itself in the middle of a fight.
- **NPCs' friends join in:** attack an NPC with followers or allies and they come to its aid, as
  in the original game, and a companion you attack stops following you.
- **Quests that react to a fight** (an NPC who notices you attacked someone) see your fight.
- **Keening and Sunder without Wraithguard** hurt you again, and other magic that drains your own
  health works as in the original game.
- **Account page:** downloading a copy of your account data works, and deleting your account
  signs you out everywhere at once.
- **Duel challenges** from a player you blocked no longer reach you, and a challenge is not
  repeated while one is waiting.
- **Single player:** answering **Yes** when the game asks about a save's missing or reordered
  plugins now loads the save, and the **Download save** button works while the game has the mouse.

## Known limits

- **Desktop or laptop only,** with a keyboard and mouse, in Chrome or Edge 133 or later or
  Firefox 134 or later. Safari, iPhone, iPad and Android phones and tablets cannot play yet.
  8 GB of memory or more is best; a computer without a working graphics card will be too slow.
- **Lag:** a bad connection can freeze everything for a moment, and at high ping a melee swing at
  a moving enemy misses more often than in single player.
- **Some quest changes are still shared.** A few quest scripts change the world for everyone, not
  just for the player who caused them: some doors and levers a script turns, region weather a
  quest changes, and creatures a script spawns. You may also see a journal entry when someone
  else finishes a hostile quest NPC near you. Mods' quests are shared.
- **No group content yet:** world events, festivals and the bounty board are off, and enemies do
  not get stronger for bigger parties.
- **Single player and online characters never mix.** Nothing carries over in either direction.
- **No saving or loading in the online game:** your character is saved by the server as you play.
  F5 and Ctrl+R are blocked on purpose; leave through the in-game menu.

## Found a bug?

Please tell us. The most useful report has:

1. the time (UTC) and your character's name,
2. where you were (the town or cell),
3. what you did, what you expected and what happened,
4. a screenshot if you can.

If the game got stuck or broke, add `?hud=1` to the address the next time you play, press the
backtick key (`` ` ``) when it happens, and copy the log into your report before you reload.

Send it to: <!-- maintainer: add the public bug-report channel (Discord, forum or e-mail) here -->

To report another *player* for their behaviour, use the Report button in the Social window
(**O**).
