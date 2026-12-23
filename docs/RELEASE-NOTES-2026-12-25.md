<!--
FOR THE COORDINATOR, NOT FOR PLAYERS. Plane OT3-2127. The published text must not hold this block or the marks:
    sed -E '/^<!--$/,/^-->$/d; s/ *<!--.*-->//' docs/RELEASE-NOTES-2026-12-25.md

Range: 8093645c (live since 2026-12-09) to the integration branch at 26a83a1e5. Fixes merged later are not in it.

The mark at the end of a line says what stands behind it; bare numbers are findings:
- PROVEN by sNNNN: that scenario passed in a browser on a build of this range (up to 60271e3a). It must pass again on the
  release images. "in part": the scenario plays some of the line's findings, the rest has unit tests.
- NOT PROVEN YET: unit tests only so far. "run sNNNN" names scenarios that play some of it. A line whose proof fails is
  deleted, whole line.
- CLASSES: true only with [sharing] scriptClasses on (decided: on, if the release build passes with it). Off: delete it.
- sNNNN* turns script classes on by itself.
- Failed at their last run before 23 December 07:40 UTC, so their lines hang on the final run: s1886, s1935, s2017, s2033,
  s2065, s2077, s2133, s2156, s2187, s2188, s2189, s2200, s2201, s2205, s2571. Some have had a fix or a mended scenario since.

Left out, because they are off in this release: grass, distant hills in their true shape, lamp shadows, easing between
movements, lighter shallows, several simulators, the memory saver, the newcomers' line in a slow world. Left out as open:
1214 (first step off the ship), 1740 (Ctrl + W), 684 (friends who go on without the leader).
-->

# OpenTES3 update: Christmas night, 25 December 2026

This is the biggest update since the playtest began. It is mostly about one thing: playing Morrowind from start to
finish, alone or with friends, without the online part getting in your way.

**If you have the game open when the update arrives,** the page reloads itself once and you are back in. If a box says
that you cannot join, press **F5**. Your character and what you carry are kept. <!-- NOT PROVEN YET: 584, 1497; unit tests -->

## The ten things you will notice first

1. **A friend's quest no longer breaks yours.** Whom they kill, send away or fail stays their story; what you do together
   counts for both. <!-- NOT PROVEN YET: 1180-1187, 1273, 1284-1290, 1851; run s1604, s1749, s1886 -->
2. **A lost connection or a closed page** no longer costs you quest steps, rewards or loot. <!-- PROVEN in part by s1706, s1801; 312, 404, 554-557, 915, 987, 1156, 1159, 1381, 1440, 1443, 1446, 1501, 1502, 1505, 1535, 1556, 1890; run s2033; stays only if s1801 and s2033 pass; s2085 lost the last blow and the magicka before a logout on 23 December -->
3. **Stuck quests move again.** If an old fault left your character stuck, the game mends it at your next login wherever
   your journal shows what is missing. <!-- NOT PROVEN YET: 942, 1260, 1464, 1494, 1550, 1551, 1553; unit tests -->
4. Things you lay on the ground now stay there, and your friends can pick them up: arrows, gold, things you found, and
   things dropped from a height. <!-- 1527 to 1529 PROVEN by s2193 on 60271e3a in part; 1530 fixed later, NOT PROVEN YET: run s2193 -->
5. **Far fewer stops.** Many doors, new places, new armour, first spells and first sounds held the picture while files were
   read; most of those files now come ahead of you. Some short stops remain. <!-- NOT PROVEN YET: 826, 827, 922, 924-929, 1662-1664, 1668, 1766-1768; run s2027, s2028, s2093 -->
6. **The game starts sooner:** the download begins as soon as you have signed in, and if you come back, the game no longer
   loads a place first that you never see. <!-- NOT PROVEN YET: 1931 (unit tests, a small page in Chromium), 924 (run s2026, plays this half only) -->
7. **People walk like people.** Townsfolk, companions and other players slide past their place and back, get stuck behind a
   crate or fall out of the world far less often. <!-- PROVEN in part by s2166; 519-523, 1231, 1405-1407, 1754, 1917; run s2115, s2118 -->
8. **Weapons do their full damage,** and the sound of a miss belongs to the right enemy. <!-- NOT PROVEN YET: 429, 1918; unit tests -->
9. **A better picture:** new water, softer light, sharper walls and floors, and people who stretch and look around. <!-- NOT PROVEN YET: see "Looks" -->
10. **Room for more:** the world can hold 256 players instead of 30, and the server does much less work for each of them.
    <!-- NOT PROVEN YET: OT3-535, 1020-1024, 1027, 1028, 1030-1036, 1040, 1951; wording hangs on tonight's crowd run and on the opening cap the maintainer chooses (perhaps 100 at first) -->

## Quests and parties

- **Friends keep up with each other.** When a friend finishes a step beside you, your quest moves too: the next question is
  there to ask, people have moved, waiting days start, and reputation and skill points arrive. <!-- PROVEN in part by s1749; 466-471, 736, 1270, 1271, 1282, 1603, 1800 -->
- **Your own answer.** Where the reward or the side differs from person to person (Raven Rock, vampire clans), you decide
  for yourself. <!-- NOT PROVEN YET: 504, 1272, 1287, 1853; run s1761, s2065 -->
- **Quest enemies are there for you,** also if a stranger or a friend was first. <!-- NOT PROVEN YET: 497, 500, 626, 632, 765, 890, 1005-1008, 1470, 1485, 1619; run s1764 -->
- **Every kill counts, once:** when you leave quickly, when friends share the enemies out, and when several of one kind
  fall together. <!-- NOT PROVEN YET: 631, 1430, 1432, 1465, 1469, 1482, 1552, 1554, 1645; run s2185, s2195, s2201 -->
- **Private story fights** stay whole when a friend walks in, leaves or joins in the middle, and after a reload. If you
  fall and your friends win, you can fight again. <!-- PROVEN in part by s1604; 680, 682, 685, 687, 689, 691, 693, 771, 774-778, 864, 904, 1378, 1480 -->
- **People your quest has calmed talk to you,** and stay calm. <!-- NOT PROVEN YET: 676, 1433, 1434, 1444; run s2171, s2176 -->
- **People who walk for a quest** go their whole way, for everybody who watches. Fargoth finds his stump, and takes no gold of yours. <!-- NOT PROVEN YET: 910, 1360, 1361, 1400, 1463, 1474, 1475; run s2156, s2065 -->
- **Companions, escorts and pack animals** stay with you through doors, hatches, trips, reloads and new party leaders, wait
  where you told them to, wear what you give them and keep what they carry. <!-- PROVEN in part by s2169; 210, 296, 524, 709, 740-747, 903, 905, 1431, 1442, 1460, 1462, 1600, 1756, 1880-1882 -->
- **Follow** on your leader's strider, boat or guide works while they talk or fight, when their line drops, and never drops
  you in mid-air. <!-- NOT PROVEN YET: 461, 803, 806, 1884, 1885, 2000; unit tests -->
- **Invitations wait** for a friend who is making a character, talking or trading, and can be sent again. <!-- NOT PROVEN YET: 589, 1100, 1108, 1109; unit tests -->
- **A question you did not answer is asked again,** also after you closed the page on it. <!-- PROVEN in part by s1726; 436, 884, 1850; run s1725 -->
- **Bodies wait for you.** What a quest's enemy carried can be taken by everybody who won the fight, also the next evening.
  <!-- NOT PROVEN YET: 482, 645, 735, 780, 790, 1140, 1142, 1143, 1483, 1720-1723, 1840; run s2177 -->
- **The main quest:** Dagoth Gares speaks only to whom Caius sent, Nibani Maesa's answers count in any order, the doors
  under Red Mountain stay open, and Azura speaks also if you had left before. <!-- PROVEN in part by s1108; 559, 690, 1410, 1602 -->
- **Tribunal** can be finished together: Almalexia comes for both of you, bridges and cave-ins stay as you left them, and
  death in the Clockwork City does not put you out of it. <!-- PROVEN in part by s1941; 692, 696, 885, 1001-1003, 1450, 1452, 1453, 1557; run s2178 -->
- **Bloodmoon** can be finished together: the Skaal stones, the hunts, the battle for the village, Hircine's maze and
  Raven Rock, which grows in your own time. <!-- NOT PROVEN YET: 465, 468, 633, 636-639, 808, 889, 1379, 1458, 1459, 1555; run s1747, s1882, s2065 -->
- **People in quests do what their story says:** the attack on Falco happens, freed slaves hand over their bracers, and
  arguments turn into fights. <!-- CLASSES; NOT PROVEN YET: 055, 056, 061, 176, 177, 183, 184, 1570; run s723, s1341*, s1575*, s1576* -->
- **Guilds:** the Mages Guild takes you back, writs are honoured, reputation earned before joining is kept, and several
  promotions in one talk all count. <!-- NOT PROVEN YET: 190, 621, 1160, 1280, 1538; run s1598, s2126 -->
- **Slaves:** those you buy follow you and stay yours; those you free stay free, and only in your world. <!-- NOT PROVEN YET: 640, 641, 709, 726, 941, 1922; run s1891 -->
- **Vampires and werewolves:** a change or a cure is no longer left half done, the dreams go on, the hunger comes every night,
  and a cure taken in time works. <!-- NOT PROVEN YET: 590, 594, 596, 986, 987, 989, 1261, 1781, 1783; run s1841, s1844, s1845 -->
- **Arena duels** can be fought again after a loss. <!-- NOT PROVEN YET: 697; run s1942 -->
- **Your stronghold** is yours also while you follow a friend who has none. <!-- NOT PROVEN YET: 812, 1285; unit tests -->
- **Very long games** keep changing the world. <!-- NOT PROVEN YET: 1415, 1456; unit tests -->

## Combat and magic

- **No swings you did not make** after a spell, a menu or a respawn, and a blow no longer glues you to the floor. <!-- NOT PROVEN YET: 425, 427, 431, 433, 606; unit tests -->
- **You see what is coming:** enemy arrows and spells fly and glow, hits flash, shields block. <!-- PROVEN in part by s1782; 430, 536-538, 575, 1893 -->
- **Enemies stay in the fight.** They no longer run off or stand helpless when players are in many places, and strike whoever
  is in reach. <!-- NOT PROVEN YET: 1144, 1325, 1472, 1750; run s1933 -->
- **The first blow** at somebody who has just come into view reaches them. <!-- NOT PROVEN YET: 1466, 1467, 1499; unit tests -->
- **Quiet arrivals:** no shouts and battle music at a door when nobody attacks. <!-- NOT PROVEN YET: 1901; unit tests -->
- **Friends are not in the way** of your blow, arrow or fireball, and area magic spares them, their companions and
  peaceful people. <!-- NOT PROVEN YET: 961, 962, 966, 971, 972, 977; unit tests -->
- **Your companions and summons** forgive a stray blow, and strangers can neither kill nor command them. <!-- PROVEN in part by s1334; 525, 963, 964, 968 -->
- **Healing, blessings and potions** do what they say, for as long as they say, also from a friend and also two of a kind.
  <!-- PROVEN in part by s2157; 260, 261, 960, 1370, 1371, 1375, 1521, 1522, 1872 -->
- **Strong potions, spells and enchantments you made** are kept, whatever others have made. <!-- NOT PROVEN YET: 609, 627, 907, 913, 916, 1120, 1690, 1691; unit tests -->
- **Health and magicka** stay right when a Fortify, a Drain or a ring begins or ends, or when you log in. <!-- NOT PROVEN YET: 1121-1129, 1131, 1520, 1870; unit tests -->
- **Absorb and curses** take from the right person; diseases no longer spread to everyone you punch. <!-- NOT PROVEN YET: 262-265, 434, 988, 1894, 1895; run s1608 -->
- **Story characters** can be hit by magic like by a sword. <!-- NOT PROVEN YET: 530, 967; unit tests -->
- **Two swords, shields or rings of one kind:** you fight with the one in your hand, and a repair or recharge stays on it.
  <!-- NOT PROVEN YET: 1523, 1524, 1700; run s2206 -->
- **Guards:** a paid fine is paid, two guards no longer quarrel over you, and they stop when you have left town. <!-- PROVEN in part by s1811, s1812, s1995; 560, 561, 805, 1305, 1440, 1534, 1702; run s2133 -->
- **Thieves:** the sneak sign tells the truth, and nobody turns round while your hand is in their pocket. <!-- PROVEN in part by s2132; 1300, 1301, 1303, 1525, 1526, 1536 -->
- **Self-defence** against a witness or a guild mate is no crime. <!-- NOT PROVEN YET: 1615, 1616; run s2200 -->
- **Ambushes** appear beside you, not under the floor, and nobody hurts you during a story movie. <!-- NOT PROVEN YET: 518, 1306; run s2041, s2134 -->

## The world and other players

- **Other players move like themselves:** they run, jump, fly, swim, turn, sneak and cast as they really do, also in a
  crowd, and arrive dressed. <!-- NOT PROVEN YET: 380, 382, 456-458, 571, 572, 576, 577, 579, 1910, 1911, 1914-1916; run s1790, s2197 -->
- **Friends in the distance** stay in sight, and one hurt far away no longer freezes your game. <!-- PROVEN in part by s131; 1398, 1511, 1512; run s2188, s2189 -->
- **Nobody blocks a doorway:** friends, their companions and summons let you pass, and doors open past somebody who stands
  there. <!-- NOT PROVEN YET: 578, 688, 1113, 1146, 1232, 1233; run s1932, s1935, s2084, s2118 -->
- **What is dead stays dead,** where it fell, and does not rise around your party. <!-- PROVEN in part by s1936; 445, 448, 779, 1490-1492; run s2187 -->
- **Busy places fill up again,** and whoever comes back stands at their own place. <!-- NOT PROVEN YET: 529, 880, 882; run s2017, s2116 -->
- **Doors, gates and walls** stay as you left them, for you and your friends. <!-- NOT PROVEN YET: 452, 526, 819, 886, 1185, 1414; run s2043, s2187 -->
- **Hazards** hurt you only where you see them. <!-- PROVEN by s1951* with script classes on; 701 -->
- **People remember you:** those you have won over still like you after a login. <!-- NOT PROVEN YET: 730, 909, 1503, 1504, 1533; unit tests -->
- **Chests, plants and strongholds** give what they show, and your things are safe from passers-by. <!-- PROVEN in part by s1709; 330, 417, 451, 653, 1558, 1843; run s1703, s1740 -->
- **Trade:** the window keeps what you type, nobody loses a payment, and what you sold by mistake stays with the merchant
  longer. <!-- NOT PROVEN YET: 392, 652, 917, 1102, 1106, 1116, 1163, 1693; unit tests -->
- **You come back where you were,** and sold clothes stay sold. <!-- PROVEN in part by s1705, s1713; 402, 540, 801, 811, 1241, 1441 -->
- **Making a character** survives a reload, with every answer you gave, and nobody leaves the census office into a wall.
  <!-- NOT PROVEN YET: 552, 553, 588, 1213, 1585; run s630, s2110 -->
- **When the server starts again,** wounded, moved and angry people are as you left them. <!-- PROVEN in part by s2013; 521, 862, 863, 865, 1412 -->
- **Chat and players list:** every line once, your chat is not shown to the next person at your computer, the list shows
  everybody and no longer jumps under your mouse. <!-- NOT PROVEN YET: 1105, 1709, 1710, 1831, 1832; unit tests -->
- **Unwanted attention:** whispers, letters, trade and duel requests from strangers have a limit, and names that imitate
  staff or your friends are refused. <!-- NOT PROVEN YET: 1791-1793, 1835, 1836; unit tests -->

## Getting in, speed and loading

- **Signing in:** an invite code works however you paste it, "Back to sign-in" really signs you out, and a slow server is
  no longer taken for a "no". <!-- NOT PROVEN YET: 1250, 1251, 1253, 1254, 1711-1715, 1717-1719, 1832; unit tests -->
- **A full world** gives you a place in line that you keep, and lets you back in first after a lost connection. <!-- NOT PROVEN YET: 551, 658, 659, 1025, 1257, 1258; run s2120 -->
- **The first visit no longer freezes** on the loading screen, and the loading screen is quiet. <!-- PROVEN by s1719, s1831; 400, 455, 580 -->
- **The download** keeps what it has, does not hang at "100%", and copes with a slow line, where
  "New Game" in single player loads faster too. <!-- NOT PROVEN YET: 660, 661, 666-668, 883, 1343, 1393, 1539, 1543; 1347, 1348 (no numbers: one run each); unit tests -->
- **Fewer small stops in towns,** when somebody speaks, a fight begins or a crowd comes into view. <!-- NOT PROVEN YET: 710-712, 920, 921, 1518, 1519, 1660; run s2025 -->
- **Small and older computers:** the game picks a quality that fits, lowers it by itself, and needs less memory. <!-- NOT PROVEN YET: OT3-1820, OT3-1837, 1210, 1349, 1661, 1665, 1666; run s1999, s2148 -->
- Firefox: if your graphics card or its driver restarts while you play, the game now comes back by itself within seconds
  instead of showing a frozen picture until you close the tab. <!-- NOT PROVEN YET: 1773 -->
- **Other browsers too** come back after a graphics fault, on the better graphics system. <!-- NOT PROVEN YET: 820, 821, 823, 825, 1310-1316, 1319, 1515, 1774; run s1998, s2137 -->
- **Firefox** gives you the mouse at the first click. <!-- NOT PROVEN YET: 1341; tried by hand -->
- **Single player:** a lost graphics card, a full disk or a failed save no longer costs you your progress, and the game
  waits while its tab is hidden. <!-- NOT PROVEN YET: 1081, 1086-1090, 1093, 1677; run s2077 -->
- **Messages you can read:** the page says what happened and what to do next. <!-- NOT PROVEN YET: 585, 587, 1080, 1084, 1085, 1713; unit tests -->

## Looks

The game chooses low, medium or high quality for your computer. What is only for the higher levels says so.

- **People and creatures are alive when they stand still:** they stretch, dancers dance, creatures growl. <!-- NOT PROVEN YET: OT3-2663; run s2571 -->
- **Torches where it is dark,** and rain puts out only those it falls on. <!-- NOT PROVEN YET: OT3-2669; run s2170 -->
- **New water** (medium and high): light on the bottom, foam at the shore. On every level the sea follows the wind. <!-- NOT PROVEN YET: OT3-1306, OT3-2066; pictures -->
- **Light:** faces and corners in dim rooms are warmer, smoke no longer shines at night, and hills behind you throw their
  shadow. <!-- NOT PROVEN YET: OT3-1296, OT3-1736, OT3-2059, OT3-2128; run s2004 -->
- **Medium and high:** haze in the distance, softer shadows, and wood, plaster and stone that stay sharp up close. <!-- NOT PROVEN YET: OT3-1186, OT3-1065, OT3-2213; pictures -->
- **Separate graphics cards:** soft shading where things touch, stone and metal that catch the light, eyes that get used to
  the dark; on high also sun rays, smooth edges and twice the view. <!-- NOT PROVEN YET: OT3-1110, OT3-1115, OT3-1192, OT3-1199, OT3-2065, OT3-2069; run s990 -->
- **Materials:** grass, leather, fur and plaster no longer shine like steel or look like rough stone. <!-- NOT PROVEN YET: OT3-2510; pictures -->
- **Magic is seen:** glowing hands, summoning flashes, shields and enchanted armour, on you and on others. <!-- NOT PROVEN YET: 906, 1374, OT3-2680, OT3-2681, OT3-2684; run s2021, s2197 -->
- **Archers** aim up and down, and friends at another point of the story are clean, see-through figures. <!-- NOT PROVEN YET: OT3-2475, OT3-2705, OT3-2733; run s2187 -->
- **Your own figure** stands in the inventory window again, complete and in its own race. <!-- PROVEN in part by s1911; 669, OT3-2056, OT3-3074; run s1011 -->
- **The world map** shows and remembers where you were. <!-- PROVEN in part by s2003; 558, 723, OT3-2081, OT3-2084 -->
- **Bad weather on the older graphics system** no longer hides the whole land. <!-- NOT PROVEN YET: 1678; run s2205 -->

## Controls

- **Mouse:** the same speed at every window size, no piece of a quick turn is lost, Esc does not throw the view around, and
  the click that brings you back is no blow. <!-- PROVEN in part by s1851; 242, 603, 604, 1739 -->
- **Keys** no longer stick when you open the chat or switch windows, also on a Mac, and the page's keys fit German and
  Dvorak keyboards. <!-- PROVEN in part by s1851; 600, 1735, 1736, 1738 -->
- **Keyboard and controller** work in the page's own windows. <!-- NOT PROVEN YET: 1942, 1943, 1946; unit tests -->
- **Small and scaled screens:** menus keep their size, and long windows keep their buttons. <!-- NOT PROVEN YET: 1517, 1940, 1941; unit tests -->
- **Copy and paste** work in the game's own fields, and the mouse's side buttons no longer leave the page. <!-- PROVEN in part by s1851; 601, 602 -->
- **Quick clicks count** on a trackpad, "How many?" is about the stack you clicked, and the free camera works again. <!-- NOT PROVEN YET: 420, 428, 605; unit tests -->

Thank you for playing, for every report, and for your patience. A good Christmas from Vvardenfell!
