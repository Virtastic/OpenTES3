<!--
FOR THE COORDINATOR, NOT FOR PLAYERS. Plane OT3-2127. The published text must not hold this block or the marks:
    sed -E '/^<!--$/,/^-->$/d; s/ *<!--.*-->//' docs/RELEASE-NOTES-2026-12-25.md

Range: 8093645c (live) to the integration branch at d854f069d, 23 December 15:04 UTC.

The mark at the end of a line says what stands behind it; bare numbers are findings:
- TONIGHT sNNNN: waits for that run, 23 to 24 December. Red: delete the line or that half.
- run sNNNN: not on tonight's list. UNPROVEN without either, and UNIT: unit tests only. UNIT lines say no more than those show.
- GOES UNLESS sNNNN PASSES: delete the line on 25 December if it has not.
- OLD sNNNN: passed, but the code changed since (RELEASE-2026-12-25.md section 3): no proof.
- PROVEN by sNNNN: passed on a build up to 60271e3a; must pass again on the release images. PARTLY sNNNN: the same, for some of
  the line's findings.
- CLASSES: only with [sharing] scriptClasses on. sNNNN* turns them on by itself.
- Red at their last run: s1886, s1935, s1982, s1983, s2017, s2033, s2065, s2077, s2085, s2123, s2133, s2134,
  s2156, s2187, s2188, s2189, s2200, s2201, s2205.

"Looks" follows graphics-overhaul/claims-sheet.md. Out until a picture or run shows it: light on the bottom and foam;
sun rays; smooth edges; bigger moons; clear ghosts and
archers aiming (s2187); no shining smoke at night; people who stretch and dance (s2571); torches only where it is dark
(s2170). Judged and out: soft shade in corners, sharp walls, more stars. No picture: eyes that get used to dark halls.
Repaired meshes stay out until the maintainer has decided about OT3-2480.

Out as off: release-look.md section 3, several simulators, the memory saver, the line in a slow world. Open: 1214, 1740, 684.
-->

# OpenTES3 update: Christmas night, 25 December 2026

This is the biggest update since the playtest began. It is about playing Morrowind from start to
finish, alone or with friends, without the online part getting in your way.

**If you have the game open when the update arrives,** the page reloads itself once and you are back in. If a box says
that you cannot join, press **F5**. Your character and what you carry are kept. <!-- UNPROVEN: 584, 1497 -->

## The ten things you will notice first

1. **A friend's quest no longer breaks yours.** Whom they kill, send away or fail stays their story; what you do together
   counts for both. <!-- UNPROVEN: 1180-1187, 1273, 1284-1290, 1851; run s1604, s1749, s1886 -->
2. **A lost connection or a closed page** no longer costs you quest steps, rewards or loot. <!-- OLD s1706, s1801; 312, 404, 554-557, 915, 987, 1156, 1159, 1381, 1440, 1443, 1446, 1501, 1502, 1505, 1535, 1556, 1890; TONIGHT s2033, s2085; delete unless both pass -->
3. **Stuck quests move again.** If an old fault left your character stuck, the game mends it at your next login wherever
   your journal shows what is missing. <!-- UNPROVEN: 942, 1260, 1464, 1494, 1550, 1551, 1553 -->
4. Things you lay on the ground now stay there, and your friends, or anybody else, can pick them up: arrows, gold,
   things you found, and things dropped from a height. <!-- PARTLY s2193; 1527-1530; run s2193 -->
5. **Far fewer stops.** Doors, new places, new armour, first spells and sounds held the picture while files were
   read; most now come ahead of you. Some short stops remain. <!-- UNPROVEN: 826, 827, 922, 924-929, 1662-1664, 1668, 1766-1768; run s2027, s2028, s2093 -->
6. **The game starts sooner:** a first visit waits for far less before it begins, the download starts as soon as you have
   signed in, and if you come back, no place is loaded first that you never see. <!-- 1930, 1931, 924; s2221: engine after 44 s, not 94, but RED for long stops; mended, TONIGHT again; run s2026 -->
7. **People walk like people.** Townsfolk, companions and other players slide about, get stuck behind a crate or fall
   out of the world far less often. <!-- PARTLY s2166; 519-523, 1231, 1405-1407, 1754, 1917; run s2115, s2118 -->
8. **Weapons do their full damage,** and the sound of a miss belongs to the right enemy. <!-- UNPROVEN: 429, 1918 -->
9. **A better picture:** green leaves in the shade for everybody and, except on low, shadows by moonlight. <!-- see "Looks" -->
10. **Room for more:** the world can hold 256 players instead of 30, and the server does much less work for each of them.
    <!-- UNPROVEN: OT3-535, 1020-1024, 1027, 1028, 1030-1036, 1040, 1951; TONIGHT crowd run; wording hangs on it and the opening cap -->

## Quests and parties

- **Friends keep up with each other.** When a friend finishes a step beside you, your quest moves too: the next question is
  there to ask, people have moved, waiting days start, and reputation and skill points arrive. <!-- GOES UNLESS s1749 PASSES; 466-471, 736, 1270, 1271, 1282, 1603, 1800 -->
- **Your own answer.** Where the reward or the side differs from person to person (Raven Rock, vampire clans), you decide
  for yourself, and a friend who took another road does not end yours. <!-- UNPROVEN: 504, 1272, 1287, 1853, 1856, 1857; TONIGHT s2065, s2123; run s1761 -->
- **Quest people and enemies are there for you,** also if a stranger or a friend was first. <!-- UNPROVEN: 497, 500, 626, 632, 765, 890, 1005-1008, 1470, 1485, 1619, 1763, 1990; TONIGHT s1102; run s1764 -->
- **Every kill counts, once:** when you leave quickly, when friends share the enemies out, and when several of one kind
  fall together. <!-- GOES UNLESS s2201 PASSES; UNPROVEN: 631, 1430, 1432, 1465, 1469, 1482, 1552, 1554, 1645; run s2185, s2195, s2201 -->
- **Private story fights** keep their wounded and their dead when your leader walks in or leaves, and whom you have beaten
  stays beaten when you leave or reload. If you fall, wake up elsewhere and your friends win, you can still fight that
  opponent. <!-- UNIT; fuller if s1604 passes: 682, 689, 693, 771, 1480 -->
- **People your quest has calmed** are calm for you and your party, and your game no longer says that they are in combat.
  <!-- UNIT: 676, 1433, 1434, 1444 -->
- **People who walk for a quest** go their whole way, for everybody who watches, also when the server starts
  again. Fargoth finds his stump, and takes no gold of yours. <!-- UNPROVEN: 910, 1360, 1361, 1400, 1463, 1474-1476, 2062; TONIGHT s184, s2156, s2065 -->
- **Companions, escorts and pack animals** stay with you through doors, hatches, trips, reloads and new party leaders, fight
  beside you, wait where you told them to, wear what you give them and keep what they carry. <!-- OLD s2169; 210, 296, 524, 709, 740-747, 903, 905, 1431, 1442, 1460, 1462, 1600, 1756, 1880-1882, 2104, 2105; TONIGHT s1983; run s2222 -->
- **Follow** on your leader's strider, boat or guide works while they talk or fight, when their line drops, and never drops
  you in mid-air. <!-- UNPROVEN: 461, 803, 806, 1884, 1885, 2000 -->
- **Invitations wait** for a friend who is making a character, talking or trading, and can be sent again. <!-- UNPROVEN: 589, 1100, 1108, 1109 -->
- **A question you did not answer is asked again,** also after you closed the page on it. <!-- GOES UNLESS s1726 PASSES; 436, 884, 1850; run s1725 -->
- **Bodies wait for you.** A quest enemy's body stays six hours for everybody who won the fight, and two weeks if it holds
  something that exists only once. <!-- UNIT: 482, 645, 735, 780, 790, 1140, 1142, 1143, 1483, 1720-1723, 1840 -->
- **The main quest:** Dagoth Gares speaks only to whom Caius sent, the package for Caius is back at your
  next login if you lose it, Nibani Maesa's answers count in any order, the doors
  under Red Mountain stay open, and Azura speaks also if you had left before. <!-- PARTLY s1108; 559, 690, 1410, 1602, 2067; TONIGHT s1108 -->
- **Tribunal** can be finished together: Almalexia comes for both of you, bridges and cave-ins stay as you left them, and
  death in the Clockwork City does not put you out of it. <!-- PARTLY s1941, s2178; 692, 696, 885, 1001-1003, 1450, 1452, 1453, 1557; TONIGHT s1941 -->
- **Bloodmoon** can be finished together: the Skaal stones, the hunts, the battle for the village, Hircine's maze and
  Raven Rock, which grows in your own time. <!-- UNPROVEN: 465, 468, 633, 636-639, 808, 889, 1379, 1458, 1459, 1555; TONIGHT s2065; run s1747, s1882 -->
- **People in quests do what their story says:** the attack on Falco happens, freed slaves hand over their bracers, and
  arguments turn into fights. <!-- CLASSES; UNPROVEN: 055, 056, 061, 176, 177, 183, 184, 1570; TONIGHT s723; run s1341*, s1575*, s1576* -->
- **Guilds:** the Mages Guild takes you back, writs are honoured, reputation earned before joining is kept, and several
  promotions in one talk all count. <!-- PARTLY s2126; 190, 621, 1160, 1280, 1538; run s1598 -->
- **Slaves:** one you bought is still yours after a login; one you freed stays free, and only in your world. <!-- UNIT: 640, 641, 726, 941, 1922 -->
- **Vampires and werewolves:** a change or a cure is whole also when your line drops in the middle, and a cure taken in the
  first three days works. The dreams go on, and a werewolf's hunger comes every night. <!-- UNIT: 590, 986, 987, 1261, 1783 -->
- **A lost Arena duel** no longer counts as still running, so you can try again. <!-- UNIT: 697 -->
- **Your stronghold** is yours also while you follow a friend who has none. <!-- UNPROVEN: 812, 1285 -->

## Combat and magic

- **No swings you did not make** after a spell, a menu or a respawn, and a blow no longer glues you to the floor. <!-- UNPROVEN: 425, 427, 431, 433, 606 -->
- **You see what is coming:** enemy arrows and spells fly and glow, hits flash, shields block, and what follows a friend out of a
  cave is no longer invisible. <!-- PARTLY s1782; 430, 536-538, 575, 1893, 2057; TONIGHT s1982 -->
- **Enemies** that cannot get at one of you turn to somebody within reach, and those that ran after a stranger are
  brought home again. <!-- UNIT: 1144, 1472 -->
- **The first blow** at somebody who has just come into view reaches them. <!-- UNPROVEN: 1466, 1467, 1499 -->
- **Friends are not in the way** of your blow, arrow or fireball, and area magic spares them, their companions and
  peaceful people. <!-- UNPROVEN: 961, 962, 966, 971, 972, 977 -->
- **Your companions and summons:** a friend's stray blow no longer turns them against your friend. Strangers cannot hurt
  your hired guards and pack animals, or take your summons by a spell. <!-- UNIT; fuller if s1334 passes: 525, 963, 964, 968 -->
- **Healing, blessings and potions** do what they say, for as long as they say, also from a friend and also two of a kind.
  <!-- PARTLY s2157; 260, 261, 960, 1370, 1371, 1375, 1521, 1522, 1872 -->
- **Strong potions, spells and enchantments you made** are kept, whatever others have made. <!-- UNPROVEN: 609, 627, 907, 913, 916, 1120, 1690, 1691 -->
- **Health and magicka** stay right when a Fortify, a Drain or a ring begins or ends, or when you log in. <!-- UNPROVEN: 1121-1129, 1131, 1520, 1870 -->
- **Absorb and curses** take from the right person, and only once; diseases no longer spread to everyone you punch. <!-- UNPROVEN: 262-265, 434, 988, 1786, 1894, 1895; TONIGHT s2085; run s1608 -->
- **Two swords, shields or rings of one kind:** the one you wear is the one that counts in a fight, also after a repair or a
  recharge. <!-- UNIT: 1523, 1524, 1700 -->
- **Guards:** a paid fine is paid, also for a second guard, and the witness and your companion stop fighting too. They
  give up when you have left town. <!-- PARTLY s1995; OLD s1811, s1812; 560, 561, 805, 1305, 1440, 1534, 1702, 1864, 1866; run s2133 -->
- **Thieves:** the sneak sign tells the truth, you stay crouched when your line stutters, and nobody turns round while your
  hand is in their pocket. <!-- PARTLY s2132; 1300, 1301, 1303, 1525, 1526, 1536, 2060; TONIGHT s2132 -->
- **Self-defence** against a witness or a guild mate is no crime. <!-- GOES UNLESS s2200 PASSES; UNPROVEN: 1615, 1616; run s2200 -->
- **Ambushes** appear beside you, not under the floor, and nobody hurts you during a story movie, which holds the game and
  ends with Esc. <!-- UNPROVEN: 518, 1306, 2106, 2107, 2109; TONIGHT s2134; run s2041 -->

## The world and other players

- **Other players move like themselves:** they run, jump, fly, swim, turn, sneak and cast as they really do, strike at
  their weapon's own speed, and arrive dressed. <!-- UNPROVEN: 380, 382, 456-458, 571, 572, 576, 577, 579, 1910, 1911, 1914-1916, 1971-1973; TONIGHT s2210; run s1790, s2197 -->
- **Friends in the distance** stay in sight, on a weak computer too, and one hurt far away no longer freezes your game. <!-- PARTLY s131; weak computer only measured, in s2189 (red); 1398, 1511, 1512; run s2188, s2189 -->
- **Nobody blocks a doorway:** friends, their companions and summons let you pass, and doors open past somebody who stands
  there. <!-- UNPROVEN: 578, 688, 1113, 1146, 1232, 1233; TONIGHT s1935; run s1932, s2084, s2118 -->
- **What is dead stays dead,** where it fell, and does not rise around your party. <!-- PARTLY s1936; 445, 448, 779, 1490-1492; run s2187 -->
- **Busy places fill up again,** and whoever comes back stands at their own place. <!-- UNPROVEN: 529, 880, 882; run s2017, s2116 -->
- **Doors, gates and walls** stay as you left them, for you and your friends. <!-- GOES UNLESS s2187 PASSES; UNPROVEN: 452, 526, 819, 886, 1185, 1414; run s2043, s2187 -->
- **Hazards** hurt you only where you see them. <!-- PROVEN by s1951* with script classes on; 701 -->
- **People remember you:** those you have won over still like you after a login. <!-- UNPROVEN: 730, 909, 1503, 1504, 1533 -->
- **Chests and plants** give what they show. What you put into a chest is yours alone, even a crate in the street. What you
  lay on the floor, others can take, except in your own stronghold. <!-- PARTLY s1703; OLD s1709; chest and floor played on the real server, no browser; 330, 417, 451, 653, 1558, 1843, 2360; run s1740 -->
- **Trade:** the window keeps what you type, nobody loses a payment, and what you sold by mistake stays with the merchant
  longer. <!-- UNPROVEN: 392, 652, 917, 1102, 1106, 1116, 1163, 1693 -->
- **You come back where you were,** and sold clothes stay sold. <!-- PARTLY s1713; OLD s1705; 402, 540, 801, 811, 1241, 1441 -->
- **Making a character:** after a reload the windows open with the answers you gave, and nobody is set down inside the walls
  of the census office. <!-- UNIT: 552, 553, 588, 1213, 1585 -->
- **When the server starts again,** wounded, moved and angry people are as you left them, and your party keeps its leader. <!-- OLD s2013; 521, 862, 863, 865, 1412, 1563, 1564; TONIGHT s2123 -->
- **Chat and players list:** every line once, your chat is not shown to the next person at your computer, the list shows
  everybody and no longer jumps under your mouse. <!-- UNPROVEN: 1105, 1709, 1710, 1831, 1832 -->
- **Unwanted attention:** whispers, letters, trade and duel requests from strangers have a limit, and names that imitate
  staff or your friends are refused. <!-- UNPROVEN: 1791-1793, 1835, 1836 -->

## Getting in, speed and loading

- **Signing in:** an invite code works however you paste it, "Back to sign-in" really signs you out, a reload keeps you
  on your characters' page, and an unfinished first character starts only when you press Play. <!-- UNPROVEN: 1250, 1251, 1253, 1254, 1711-1715, 1717-1719, 1832, 2045, 2070; TONIGHT s448 -->
- **A full world** gives you a place in line that you keep, and lets you back in first after a lost connection. <!-- UNPROVEN: 551, 658, 659, 1025, 1257, 1258; run s2120 -->
- **The first visit no longer freezes** on the loading screen, and the loading screen is quiet. <!-- PROVEN by s1719, s1831; 400, 455, 580 -->
- **The download** keeps what it has, does not hang at "100%", and copes with a slow line, where
  "New Game" in single player loads faster too. <!-- UNPROVEN: 660, 661, 666-668, 883, 1343, 1393, 1539, 1543; 1347, 1348 (one run each) -->
- **Loading in smaller pieces:** the game goes on while a voice or the music of a fight loads, and a crowd of players
  appears a few at a time. <!-- UNIT: 920, 921, 1519 -->
- **Small and older computers:** the game picks a quality that fits, lowers it by itself, and needs less memory. The land no
  longer draws in again after every shop. <!-- PARTLY s2148; OT3-1820, OT3-1837, OT3-3220, 1210, 1349, 1661, 1665, 1666; TONIGHT s1999 -->
- Firefox: if your graphics card or its driver restarts while you play, the game now comes back by itself within seconds
  instead of showing a frozen picture until you close the tab. <!-- UNPROVEN: 1773 -->
- **Other browsers too** come back after a graphics fault, on the better graphics system. <!-- 820, 821, 823, 825, 1310-1316, 1319, 1515, 1774; PARTLY s2137; TONIGHT s1997, s2135; run s1998 -->
- **Single player:** a lost graphics card, a full disk or a failed save no longer costs you your progress, and the game
  waits while its tab is hidden. <!-- PARTLY s2146; 1081, 1086-1090, 1093, 1677; run s2077 -->
- **Messages you can read:** the page says what happened and what to do next, and the front page notices
  when the server is back. <!-- UNPROVEN: 585, 587, 1080, 1084, 1085, 1713, 1949, 2046, 2047 -->

## Looks

The game chooses the quality. Low is for 6 GB of memory or less, and for small laptops with built-in graphics.

- **Shade is no longer black.** Trees have green leaves again, and you can see faces and clothes in the shade. <!-- seen on 65b8c54f, low and high; OT3-1542 -->
- **The sea follows the wind.** Except on low, the waves are stronger in an ash storm. <!-- seen on 65b8c54f, high and medium; OT3-2066 -->
- **Except on low:** by night shadows fall away from the moon, and distant land looks a little softer in the haze.
  <!-- seen on 65b8c54f: high, medium, laptop settings; OT3-1186, OT3-1142 -->
- **With a separate graphics card, except on low:** metal cups and jugs catch the candlelight, and candles have a
  soft glow. <!-- seen on 65b8c54f, high and medium; glow WebGPU only, needs [fx] hdr -->
- **High with a separate graphics card:** you see up to half as far again, to the hills behind Balmora and
  the trees across the bay of Seyda Neen. <!-- seen on 65b8c54f, view pinned; OT3-1768 -->
- **Built-in graphics** see less far than before: up to a quarter less, small laptops up to half. A precaution: on a
  few of these chips the game stopped. <!-- UNPROVEN: OT3-1499, OT3-1837; open question OT3-3170 -->
- **Magic is shown on others too:** glowing hands, the flash of a summons, fire, poison and shields, and enchanted armour.
  <!-- UNIT: 906, 1374, OT3-2680, OT3-2681, OT3-2684 -->
- **Your own figure** stands in the inventory window again, complete and in its own race. <!-- PARTLY s1911; 669, OT3-2056, OT3-3074; s1011: figure right, red for something else, mended -->
- **The world map** remembers where you were. <!-- PARTLY s2003; 558, 723, OT3-2081, OT3-2084 -->
- **On Solstheim** snow clouds are grey, no longer bright pink. <!-- seen on 65b8c54f, high; OT3-2652 -->
- **Bad weather on the older graphics system** no longer hides the whole land. <!-- seen on 65b8c54f; 1678 -->

## Controls

- **Mouse:** the same speed at every window size, no piece of a quick turn is lost, Esc does not throw the view around, and
  the click that brings you back is no blow. <!-- PARTLY s1851; 242, 603, 604, 1739 -->
- **Keys** no longer stick when you open the chat or switch windows, also on a Mac, the page's keys fit German and Dvorak
  keyboards, and new key bindings survive a reload. <!-- PARTLY s1851; 600, 1735, 1736, 1738, 2081 -->
- **Keyboard and controller** work in the page's own windows, and the keyboard on the whole way in. <!-- UNPROVEN: 1942, 1943, 1946, 2048 -->
- **Small and scaled screens:** menus keep their size, long windows keep their buttons, and Ctrl with plus or
  minus changes the text size while the mouse is free. <!-- UNPROVEN: 1517, 1940, 1941, 2114 -->
- **Copy and paste** work in the game's own fields, and the mouse's side buttons no longer leave the page. <!-- PARTLY s1851; 601, 602 -->
- **Quick clicks count** on a trackpad, "How many?" is about the stack you clicked, and the free camera works again. <!-- UNPROVEN: 420, 428, 605 -->

Thank you for playing, for every report, and for your patience. A good Christmas from Vvardenfell!
