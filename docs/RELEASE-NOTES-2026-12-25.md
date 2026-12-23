<!--
FOR THE COORDINATOR, NOT FOR PLAYERS. Plane OT3-2127. The published text must not hold this block or the marks:
    sed -E '/^<!--$/,/^-->$/d; s/ *<!--.*-->//' docs/RELEASE-NOTES-2026-12-25.md

Range: 8093645c (live since 2026-12-09) to the integration branch as merged at f2d73270d. Fixes merged later are not in it.

The mark at the end of a line says what stands behind it:
- PROVEN by sNNNN: that scenario passed in a browser on images of this range (WebGPU, 2026-12-22, build 0bc4bf81 or
  8f975dc4). It must pass again on the release images.
- NOT PROVEN YET: unit tests only so far. "run sNNNN" names scenarios that mention the finding; read the scenario's
  header before counting its pass as proof of the whole line. A line whose proof fails is deleted, whole line.
- sNNNN* turns [sharing] scriptClasses on by itself. If the release ships with the switch off, its pass proves nothing for
  players: delete the line, or run the scenario with the switch off.

Left out on purpose, because they are off in this release: grass (?grass=1), several simulators, the memory saver
(?wgunref=1), and everything that needs scriptClasses. ADD THESE LINES ONLY IF THE SWITCH GOES ON (section 4 of
docs/RELEASE-2026-12-25.md), under "Quests and parties":
- **People in quests do what their story says:** Raven Rock's attack on Falco happens, freed slaves hand over their
  bracers, and arguments that should turn into fights do. (findings 055, 056, 061, 176, 177, 183, 184; run s1341, s1575,
  s1576 and the whole proof list)

Not in it either: finding 684 (friends who go on without the leader), open, a decision for the maintainer (OT3-2032).
-->

# OpenTES3 update: Christmas night, 25 December 2026

This is the biggest update since the playtest began. It is mostly about one thing: playing Morrowind from start to
finish, alone or with friends, without the online part getting in your way.

**If you have the game open when the update arrives:** the page may say that you cannot join any more. Press **F5**
once and you are back in. Your character and everything you carry are safe. From the next update on, the page does
this for you. <!-- NOT PROVEN YET: finding 584; unit tests only, no scenario -->

## Quests and parties

- **Friends keep up with each other's quests.** When your friend finishes a step while you are there, your own quest
  moves on properly: the next question is there to ask, the people who should move have moved, and the days you have to
  wait start counting. <!-- NOT PROVEN YET: findings 466, 467, 468, 470, 471; run s996, s1749 -->
- **Rewards that differ from person to person** are no longer lost: if the friend beside you would get something else
  for an answer, you give your own answer. <!-- NOT PROVEN YET: finding 504; run s1761 -->
- **Somebody else's kill no longer ends your quest.** Many quests ask you to beat somebody who stands in the world only
  once. If another player was there first, that person is still there for you. <!-- NOT PROVEN YET: findings 497, 500, 626, 632, 638, 691, 694; run s1764 -->
- **Kills you make together count for both of you.** <!-- NOT PROVEN YET: findings 631, 681; unit tests only, no scenario -->
- **If you fall in a boss fight and your friends win it,** you can go back and fight the boss yourself. <!-- NOT PROVEN YET: finding 693; unit tests only, no scenario -->
- **Private story fights** stay whole when a friend walks in, leaves or joins your party in the middle. <!-- NOT PROVEN YET: findings 680, 682, 685; run s1604, s1931 -->
- **Quest items on bodies can be taken** by the people who won the fight, including those carried by someone who walked
  with you, and the ones Almalexia holds. <!-- NOT PROVEN YET: findings 482, 645, 780; unit tests only, no scenario -->
- **People your quest has calmed talk to you.** Some of them stayed "in combat" on your screen only, also after they had
  beaten you once. <!-- NOT PROVEN YET: findings 1433, 1434; run s2171 and the plans hh_odirniran, mt_db_carecalmo, ms_umbra, va_vamphunter; leave out if the fix is not merged -->
- **Companions no longer freeze** now and then when you leave a place, unable to walk or be hurt. <!-- NOT PROVEN YET: finding 1462; run the plan co_9a -->
- **People you escort** follow you again after a disconnect, a long trip or a change of party leader. <!-- NOT PROVEN YET: findings 210, 296, 414, 683, 741; run s1630, s1682, s1708 -->
- **Hired companions and pack animals** remember their contract and keep what you gave them, also behind the next door
  and after you log in again or the server starts again. <!-- NOT PROVEN YET: findings 740, 742, 900, 903; unit tests only, no scenario -->
- **Follow** on your leader's strider, boat or guide trip works while they talk or fight at the far end, and no longer
  drops you in mid-air beside a friend who is flying. <!-- NOT PROVEN YET: findings 461, 803, 806; unit tests only, no scenario -->
- **Invitations wait** for a friend who is still making their character, and a missed one can simply be sent again.
  <!-- NOT PROVEN YET: findings 589, 1100; unit tests only, no scenario -->
- **A question you did not answer is asked again,** also after you closed the page on it. <!-- NOT PROVEN YET: finding 436; run s1725, s1726 -->
- **Losing an Arena duel is no longer the end of it:** you can challenge again. <!-- NOT PROVEN YET: finding 697; unit tests only, no scenario -->
- **Tribunal:** dying in the Clockwork City brings you back inside it, not outside a door you cannot open.
  The same goes for Hircine's maze in Bloodmoon. <!-- NOT PROVEN YET: finding 692; unit tests only, no scenario -->
- **The Heart of Lorkhan:** the doors that open when Dagoth Ur first falls stay open for you and your party. <!-- NOT PROVEN YET: finding 690; unit tests only, no scenario -->
- **Bloodmoon:** the Skaal stones count for both friends, and the werewolf hunts, the battle for the village and the
  attack on Ingmar can be finished with a friend and after a break. <!-- NOT PROVEN YET: findings 465, 633, 636, 637, 638; run s1747, s1882 -->
- **Raven Rock** grows in your own time, not in your friend's. <!-- NOT PROVEN YET: finding 468; unit tests only, no scenario -->
- **Slaves you buy** stay yours after you log out, and a slave that one player frees is no longer gone for everybody.
  <!-- NOT PROVEN YET: findings 640, 641; run s1891 -->
- **The Nerevarine prophecies:** Nibani Maesa's answers count in whatever order you ask for them. <!-- NOT PROVEN YET: finding 559; unit tests only, no scenario -->
- **Curing people** with your own spell counts for the quests that ask for it. <!-- NOT PROVEN YET: finding 480; run s1762, s1871* -->
- **Several promotions in one talk** (guild master, Grandmaster, Archmagister) are kept. <!-- NOT PROVEN YET: findings 190, 621; run s1598 -->
- **Vampires and werewolves:** the nightly hunger comes back every night, the Ring of Hircine lets go of you again, and
  one player's stronger claws no longer change every werewolf in the world. <!-- NOT PROVEN YET: findings 590, 594, 596; run s1841, s1844, s1845 -->
- **Tribunal's bridges and cave-ins** stay as you left them after a new login. <!-- NOT PROVEN YET: findings 1450, 1452; s2178 -->
- **Both werewolves of the Skaal village** have to fall before the quest goes on, and one kill counts once. <!-- NOT PROVEN YET: finding 1465; s2185 -->
- **Very long games** keep changing the world: after quests in 512 places it used to stop. <!-- NOT PROVEN YET: finding 1456; unit tests only -->

## Combat

- **Your weapon does the damage it should.** Chop, slash and thrust now count the way you swing them; a spear or an axe
  did about half of its damage before. <!-- NOT PROVEN YET: finding 429; unit tests only, no scenario -->
- **No more swings you did not make** after casting a spell, using a lockpick, closing a menu or coming back from the
  dead. <!-- NOT PROVEN YET: findings 425, 431, 433, 606; unit tests only, no scenario -->
- **A blow no longer glues you to the floor** for half a second. <!-- NOT PROVEN YET: finding 427; unit tests only, no scenario -->
- **You can see what is shot at you:** arrows, bolts, throwing stars and spells of your enemies now fly and glow. <!-- NOT PROVEN YET: findings 537, 538; run s1782 -->
- **The first spell you throw at a townsperson works.** So does the magic in your weapon's first hit. <!-- NOT PROVEN YET: findings 530, 532; unit tests only, no scenario -->
- **Your friend's help stays on you.** Healing, Shield, Fortify and Water Breathing from a friend lasted a blink; now
  they last as long as the spell says. <!-- NOT PROVEN YET: findings 260, 261, 960; run s144, s1607 -->
- **Absorb spells** strengthen you, not a copy of you. <!-- NOT PROVEN YET: findings 262, 264, 265; run s1608 -->
- **Your companions and summons do not turn on a friend** for a stray blow. <!-- PROVEN by s1334; finding 525 -->
- **A friend or a stranger beside the enemy is no longer in the way:** your blow or arrow goes to the enemy, and area
  magic and enchanted weapons no longer burn your friends or their companions. <!-- NOT PROVEN YET: findings 961, 962; unit tests only, no scenario -->
- **Strangers can no longer kill your companion** or pack animal. <!-- NOT PROVEN YET: finding 963; unit tests only, no scenario -->
- **Assassins and night ambushes** appear beside you, not under the floor. <!-- NOT PROVEN YET: finding 518; unit tests only, no scenario -->
- **The last arrow in the quiver hits** like the others. <!-- NOT PROVEN YET: finding 535; unit tests only, no scenario -->
- **You see that you are hit:** the red flash is back, your shield visibly blocks, and a friend who arrives late in a
  fight hears the battle music too. <!-- NOT PROVEN YET: findings 430, 536, 575; unit tests only, no scenario -->
- **Diseases** no longer spread to everyone you punch. <!-- NOT PROVEN YET: finding 434; unit tests only, no scenario -->
- **Back from the dead** you have all your health, magicka and fatigue. <!-- NOT PROVEN YET: finding 426; unit tests only, no scenario -->
- **Guards:** a paid fine is paid, you can talk to a guard who is after you, and they stop running when you have left
  town. <!-- NOT PROVEN YET: findings 560, 561, 805; run s1811, s1812 -->
- **People who like you** do not attack you any more. <!-- NOT PROVEN YET: finding 564; unit tests only, no scenario -->
- **Two swords, shields or rings of one kind:** you fight with the one in your hand, and a repair or recharge stays on the one you paid for.
  <!-- NOT PROVEN YET: findings 1523, 1524; scenario being written -->
- **Levitate, Water Walking and Shield** cast again before they ran out no longer stop too early. <!-- NOT PROVEN YET: finding 1522; unit tests only -->
- **Food and other ingredients** do what they say. <!-- NOT PROVEN YET: finding 1521; unit tests only -->
- **Gedna Relvel** no longer grows stronger with every visitor. <!-- NOT PROVEN YET: finding 1454; server/test/scriptorders.test.ts; needs script classes ON -->

## The world

- **Friends move like themselves.** They run at their own speed, jump as high as they really do, fly, swim, stand on
  their own floor and fall when they are knocked down, instead of being pulled after themselves. <!-- NOT PROVEN YET: findings 380, 382, 456, 457, 458, 571, 572, 576, 577, 579; run s1790 -->
- **What is dead stays dead,** and bodies lie where they fell, also for a friend who comes later. <!-- NOT PROVEN YET: findings 445, 448; unit tests only, no scenario -->
- **Supply chests and plants** give what they show, and picked flowers stay in your pack. <!-- NOT PROVEN YET: findings 417, 451; run s1709, s1921 -->
- **Busy places fill up again** with creatures. <!-- NOT PROVEN YET: finding 880; unit tests only, no scenario -->
- **Your world map remembers** the ground you walked and the places people marked for you, every time you log in.
  <!-- NOT PROVEN YET: findings 558, 723; run s1786, s2003 -->
- **Doors** no longer open again by themselves. <!-- NOT PROVEN YET: finding 452; unit tests only, no scenario -->
- **The Clockwork City and the Dome of Udok:** what you see is what hits you. Crushers and burning oil no longer kill
  you from where they are not. <!-- NOT PROVEN YET: finding 701; run s1951* -->
- **Things you leave in your stronghold** are safe from passers-by, and what you lay down for a friend in a crowded
  place stays. <!-- NOT PROVEN YET: findings 330, 653; run s1703, s1740 -->
- **Trades are fair to the last potion:** nothing is doubled and nobody loses a payment. <!-- NOT PROVEN YET: findings 392, 652; unit tests only, no scenario -->
- **Your last minute is kept** when you close the tab, lose the connection or the server stops: quest steps, trained
  skills, rewards. <!-- NOT PROVEN YET: findings 312, 405, 556, 557; run s1707, s1721, s1801 -->
- **You come back where you were.** Now and then a character woke up in the wilds instead. <!-- NOT PROVEN YET: findings 402, 801; run s1705, s1713 -->
- **Sold clothes stay sold.** The shirt, trousers and shoes you started with no longer come back at every login. <!-- NOT PROVEN YET: finding 540; unit tests only, no scenario -->
- **Gear you made yourself** stays on you after a lost connection. <!-- NOT PROVEN YET: finding 554; run s1801 -->
- **Making a character** survives a reload and a lost connection. <!-- NOT PROVEN YET: findings 552, 553, 588; unit tests only, no scenario -->
- **When the server starts again,** wounded, moved and angry people are as you left them, and companions follow. <!-- NOT PROVEN YET: findings 862, 863; run s2013 -->
- **The chat** shows every line once, also after a reload. <!-- NOT PROVEN YET: finding 1105; unit tests only, no scenario -->
- **Mournhold** has the same weather for everyone in it. <!-- NOT PROVEN YET: finding 721; run s1785 -->
- **Friends in the distance** no longer vanish at 51 m (low) or 102 m: your party and the nearest people stay in sight. <!-- NOT PROVEN YET: finding 1512; s2189 -->
- **Doors left open stand open** when you arrive, and a friend who is dead lies still instead of falling once more. <!-- NOT PROVEN YET: OT3-2695, OT3-2718; s2187 -->

## Speed and loading

- **The first visit no longer freezes** on the loading screen. <!-- PROVEN by s1719; finding 455 -->
- **The loading screen is quiet.** You no longer hear shouting and fighting before you are in. <!-- PROVEN by s1831; findings 400, 580 -->
- **Fewer hitches.** The small stops when somebody spoke to you for the first time, when a fight began, and once every
  second in towns are gone. <!-- NOT PROVEN YET: findings 710, 711, 712, 920, 921; run s2025 -->
- **Less popping in:** the game fetches what is ahead of you sooner, and copes better with a slow line. <!-- NOT PROVEN YET: findings 660, 661, 666, 667, 668; unit tests only, no scenario -->
- **Smoother with many people online:** the server does much less work for every townsperson, so they walk and answer
  without pauses. <!-- NOT PROVEN YET: findings 516, 610, 612, 614, 618; unit tests only, no scenario -->
- **Small and older computers:** the game starts with less memory, picks a quality that fits, and lowers it by itself
  when it has to, now in single player too. <!-- NOT PROVEN YET: OT3-1820, OT3-1837, OT3-1887; run s1999 -->
- **Waiting in line works:** when the world is full you keep your place instead of being thrown out. <!-- NOT PROVEN YET: findings 551, 658, 659; unit tests only, no scenario -->
- **Long evenings:** voices and objects no longer go missing when your last sign-in was a day ago. <!-- NOT PROVEN YET: finding 586; unit tests only, no scenario -->
- **Messages you can read:** when something goes wrong, the page says what happened and what to do next. <!-- NOT PROVEN YET: findings 585, 587; unit tests only, no scenario -->
- **The game no longer freezes for good** when a friend far away is hurt. <!-- NOT PROVEN YET: findings 1398, 1511; s2188, s131, s1481 -->

## Looks

The game chooses low, medium or high quality for your computer when it starts. What is only for the higher levels says
so; everything else is for everybody.

- **People and creatures are alive when they stand still:** they stretch, look around and scratch themselves, dancers
  dance, and creatures growl and moan. <!-- NOT PROVEN YET: OT3-2663; run s2571; leave out if it ships switched off -->
- **Torches where it is dark:** guards in mines carry one by day too, nobody holds one in a lit shop, and rain puts out
  only the torches it falls on. <!-- NOT PROVEN YET: OT3-2669; unit tests only, no scenario -->
- **New water** (medium and high): sunlight dances on the bottom, the colour follows depth and place, waves leave foam
  at the shore, and it looks right from below. <!-- NOT PROVEN YET: OT3-1306; unit tests only, no scenario -->
- **Haze in the distance** (medium and high), and **sun rays** through trees and
  storms (high, separate graphics cards). <!-- NOT PROVEN YET: OT3-1186, OT3-1115; unit tests only, no scenario -->
- **Better light** (medium and high, separate graphics cards): bright skies keep their detail, and your eyes take a
  moment when you leave a dark tomb. <!-- NOT PROVEN YET: OT3-1110; run s990 -->
- **Soft shading** where things touch, and stone, wood and metal that catch the light (medium and high, separate
  graphics cards). <!-- NOT PROVEN YET: OT3-1192, OT3-1199; run s990 -->
- **Softer shadows** close to you, and warmer faces in dim rooms (medium and high). <!-- NOT PROVEN YET: OT3-1065, OT3-1736; unit tests only, no scenario -->
- **See twice as far** (high, separate graphics cards), with more detail in the far hills. <!-- NOT PROVEN YET: OT3-2065; unit tests only, no scenario -->
- **Rooms look like the original again:** the fog indoors has its old reach, and pools mirror the lamps around them. <!-- NOT PROVEN YET: OT3-1194; run s990 -->
- **Shadows from behind you:** a house or a hill at your back now shades the ground in front of you. <!-- NOT PROVEN YET: OT3-2128; run s2004 -->
- **Rain, inventory, map:** rain leans with the wind, the figure in your inventory is complete, and the explored part of the
  world map is drawn. <!-- NOT PROVEN YET: OT3-2056, OT3-2081, OT3-2084; run s1786, s2001, s2002, s2003 -->
- **The new graphics system is steadier:** if your graphics card has a hiccup, the game comes back as it was instead of
  staying black or falling back for two weeks. <!-- NOT PROVEN YET: findings 820, 821, 823, 825; run s1997, s1998 -->
- **Some tablets, phones and browsers** showed everything in black. They show Morrowind now. <!-- NOT PROVEN YET: finding 663; unit tests only, no scenario -->
- **Archers and throwers** aim up and down, load again, and what they throw leaves the hand. <!-- NOT PROVEN YET: OT3-2705, OT3-2733; s2187 -->
- **Mournhold's water** has its sun back, and long rooms fade softly on slower computers. <!-- NOT PROVEN YET: OT3-2699, OT3-2729; pictures -->

## Controls

- **Esc does not throw the view around,** and the click that brings you back into the game is not a blow any more.
  <!-- NOT PROVEN YET: findings 242, 604; run s1851 -->
- **The mouse turns at the same speed** at every window size and quality. If it feels different after the update, set
  it once in Options. <!-- NOT PROVEN YET: finding 603; unit tests only, no scenario -->
- **Keys no longer stick** when you open the chat or switch windows. <!-- NOT PROVEN YET: finding 600; run s1851 -->
- **Copy and paste** work in the game's own fields: names, search, saves. <!-- NOT PROVEN YET: finding 601; unit tests only, no scenario -->
- **The mouse's side buttons** can be used in the game and no longer leave the page. <!-- NOT PROVEN YET: finding 602; run s1851 -->
- **You can reach the door or the merchant** although another player stands in front of it. <!-- NOT PROVEN YET: finding 578; unit tests only, no scenario -->
- **"How many?"** is always about the stack you clicked. <!-- NOT PROVEN YET: finding 605; unit tests only, no scenario -->
- **The camera that turns freely around you** works again. <!-- NOT PROVEN YET: finding 420; unit tests only, no scenario -->
- **Quick clicks count** on a trackpad too, and the screen stays on while you play. <!-- NOT PROVEN YET: findings 428, 607; unit tests only, no scenario -->

Thank you for playing, for every report, and for your patience. A good Christmas from Vvardenfell!
