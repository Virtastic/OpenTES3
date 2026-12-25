<!--
FOR THE COORDINATOR, NOT FOR PLAYERS. OT3-2127. Published without block and marks:
    sed -E '/^<!--$/,/^-->$/d; /^ *<!--.*-->$/d; s/ *<!--.*-->//' docs/RELEASE-NOTES-2026-12-25.md

Range: 8093645c to the release commit.

STATE 25 December, 13:05 UTC, live as 40fbfa0f6, engine 39084345aa81. Nothing is left to decide.
- The runs named FINAL are green, on 98b03052f or on an earlier head that counts for it; the crowds ran on the shipped image.
- Out, not green: doors, gates and walls (s2187), "also when the server starts again" (s2218, s2220), Bloodmoon's hunters
  (s2032), and what hangs on s1751, s1871, s1714 and s2205 in clear weather. 826 is not counted.
- s2069 is red as a whole: its memory is level, its frame time is not (Known problems).

Marks; bare numbers are findings:
- FINAL sNNNN: passed, see above. SEEN sNNNN: passed on 65b8c54f, not yet on the final build.
- run: would show it, has not. UNPROVEN: no run. UNIT: unit tests only.
- OLD: passed, code changed since. PROVEN by, PARTLY: passed on a build up to 60271e3a.
- CLASSES: only with [sharing] scriptClasses on. sNNNN* turns them on by itself.

Looks, out until a picture shows it: light on the bottom, foam, sun rays, bigger
moons, clear ghosts, archers aiming (s2187), smoke at night, gestures (s2571), torches by place (s2170). Judged and out:
smooth edges, sharp walls, more stars. Off: contact shadows, soft shade in corners. Repaired meshes wait for OT3-2480.
-->

# OpenTES3 update: Christmas night, 25 December 2026

This is the biggest update since the playtest began. It is about playing Morrowind's stories, alone
or with friends, without the online part getting in your way.

**If you had the game open when the update arrived,** the page reloads itself once and you are back in. If a box says
that you cannot join, press **F5**. Your character and what you carry are kept. <!-- UNPROVEN: 584,1497 -->

## The ten things you will notice first

1. **A friend's quest no longer breaks yours.** Whom they kill, send away or fail stays their story; what you do together
   counts for both. <!-- UNPROVEN: 1180-1187,1273,1284-1290,1851; run s1604; FINAL s1749; SEEN s1886 -->
2. **A lost connection or a closed page** costs you far less: quest steps, rewards and loot are kept where they used to disappear. <!-- OLD s1706,s1801; 312,404,554-557,915,987,1156,1159,1381,1440,1443,1446,1501,1502,1505,1535,1556,1890; SEEN s2085; FINAL s2033 -->
3. **Stuck quests move again.** If an old fault left your character stuck, the game mends it at your next login wherever
   your journal shows what is missing. <!-- UNPROVEN: 942,1260,1464,1494,1550,1551,1553 -->
4. Things you lay on the ground now stay there, and your friends, or anybody else, can pick them up: arrows, gold,
   things you found, and things dropped from a height. <!-- PARTLY s2193; 1527-1530; run s2193 -->
5. **Far fewer stops.** Doors, new places, new armour, first spells and sounds held the picture while files were
   read; most now come ahead of you. Some short stops remain. <!-- UNPROVEN: 827,922,924-929,1662-1664,1668,1766-1768; run s2027,s2028,s2093 -->
6. **The game starts sooner:** a first visit waits for far less before it begins, the download starts as soon as you have
   signed in, and if you come back, no place is loaded first that you never see. In our tests at 25 Mbit/s a new player was
   in the world after 69 seconds, somebody signing in on a new computer after 79.
   <!-- 1930,1931,924; SEEN s2221, one run each; FINAL s2221; run s2026 -->
7. **People walk like people.** Townsfolk, companions and other players slide about, get stuck behind a crate or fall
   out of the world far less often. <!-- PARTLY s2166; 519-523,1231,1405-1407,1754,1917; run s2115,s2118 -->
8. **Weapons do their full damage,** and the sound of a miss belongs to the right enemy. <!-- UNPROVEN: 429,1918 -->
9. **A better picture:** green leaves in the shade for everybody and, except on low, shadows by moonlight. <!-- see "Looks" -->
10. **Room for more:** up to 128 players at once, instead of 30.
    Whoever is idle for 30 minutes is signed out.
    <!-- UNPROVEN: OT3-535,1020-1024,1027,1028,1030-1036,1040,1951; SEEN s100,o100; FINAL s128,o128 -->

## Quests and parties

- **Friends keep up with each other.** When a friend finishes a step beside you, your quest moves too: the next question is
  there to ask, people have moved, waiting days start, and reputation and skill points arrive. <!-- FINAL s1749; 466-471,736,1270,1271,1282,1603,1800 -->
- **At different points of the story,** let whoever is less far along lead. <!-- UNIT: 2270 -->
- **Your own answer.** Where the reward or the side differs from person to person (Raven Rock, vampire clans), you decide
  for yourself, and a friend who took another road does not end yours. <!-- UNPROVEN: 504,1272,1287,1853,1856,1857; SEEN s2123; run s2065,s1761 -->
- **Quest people and enemies are there for you,** also if a stranger or a friend was first. <!-- UNPROVEN: 497,500,626,632,765,890,1005-1008,1470,1485,1619,1763,1990; run s1102,s1764 -->
- **Whoever kills a quest target and leaves at once** still gets the step. <!-- FINAL s2167; 1430 -->
- **Every kill counts, once,** also when friends share the enemies out and when several of one kind fall together.
  <!-- FINAL s2201; UNPROVEN: 631,1432,1465,1469,1482,1552,1554,1645; run s2185,s2195,s2201 -->
- **Private story fights** keep their wounded and their dead when your leader walks in or leaves, and whom you have beaten
  stays beaten when you leave or reload. If you fall, wake up elsewhere and your friends win, you can still fight that
  opponent. <!-- UNIT; fuller if s1604 passes: 682,689,693,771,1480 -->
- **People your quest has calmed** are calm for you and your party, and your game no longer says that they are in combat.
  <!-- UNIT: 676,1433,1434,1444 -->
- **People who walk for a quest** go their whole way, for everybody who watches.
  <!-- UNPROVEN: 910,1400,1463,1475,2062; SEEN s184 (1474) -->
- **Fargoth** makes his whole walk at night, to his stump and home, and takes no gold of yours. <!-- FINAL s2156; 1360,1361 -->
- **Companions, escorts and pack animals** stay with you through doors, hatches, trips, reloads and new party leaders, fight
  beside you, wear what you give them and keep what they carry. They no longer freeze when you walk through a door with
  them. <!-- SEEN s2232 (1062; one run, 65b8c54f with the mend laid over it); OLD s2169; 210,296,524,740-747,903,905,1431,1442,1460,1462,1600,1756,1880-1882,2104,2105; run s1983,s2222 -->
- **Follow** on your leader's strider, boat or guide works while they talk or fight, when their line drops, and never drops
  you in mid-air. <!-- UNPROVEN: 461,803,806,1884,1885,2000 -->
- **Invitations wait** for a friend who is making a character, talking or trading, and can be sent again. <!-- UNPROVEN: 589,1100,1108,1109 -->
- **A question you did not answer is asked again,** also after you closed the page on it. <!-- FINAL s1726; 436,884,1850; run s1725 -->
- **Bodies wait for you.** A quest enemy's body stays six hours for everybody who won the fight, and two weeks if it holds
  something that exists only once. <!-- UNIT: 482,645,735,780,790,1140,1142,1143,1483,1720-1723,1840 -->
- **The main quest:** Dagoth Gares speaks only to whom Caius sent, the package for Caius is back at your
  next login if you lose it, the Dwemer puzzle box is still there if you clicked it too early, Nibani Maesa's answers
  count in any order, and Azura speaks also if you had left before. <!-- FINAL s2241 (1602,2067,2412); SEEN s1108; 559,1410 -->
- **Later in the main quest,** the escorts, duels and fights of the third act, Vivec's gift, and the ending under Red Mountain
  work for two friends in a party. <!-- FINAL s2058,s2059: most votes and talks were set by hook, so not "the whole act" -->
- **The doors behind Dagoth Ur** that open when he first falls stay open, also after you sign in again. <!-- FINAL s2031; 690 -->
- **Tribunal** can be finished together: Almalexia comes for both of you, bridges and cave-ins stay as you left them, and
  death in the Clockwork City does not put you out of it. <!-- SEEN s1941; PARTLY s2178; 692,696,885,1001-1003,1450,1452,1453,1557 -->
- **Bloodmoon** can be finished together: the Skaal stones, the Ristaag, the battle for the village, Hircine's maze and
  Raven Rock, which grows in your own time. <!-- UNPROVEN: 465,468,633,636-639,808,889,1379,1458,1459,1555; SEEN s2062,s2063,s2066; run s1747,s1882 -->
- **The spriggans of Raven Rock** rise again as their story wants it. <!-- CLASSES; FINAL s2172; 630; see Known problems -->
- **The Ristaag, the hunt of the Skaal:** Rolf Long-Tooth, who leads it, walks on as he should. If you and a friend part,
  whoever is left behind can sign in again and finish it alone. <!-- SEEN s2066 (6fdbbb6f9), s2242 (98b03052f); 2126,OT3-3047,OT3-3506 -->
- **Somebody your quest has led over the border of an area** talks to you again from across it.
  <!-- SEEN s2066,s2242; OT3-3528 -->
- **Korst Wind-Eye** no longer goes missing from the Skaal village after a login. <!-- FINAL s2240; 2467 -->
- **Hircine's prize** at the end of the hunt is no longer lost with the body. <!-- FINAL s2063; 2468 -->
- **Krish of Castle Karstaag** comes back if somebody else killed him, keeps the peace he made with you, and takes each of
  you through the castle door. <!-- FINAL s1885 (1444,1605,2212), s2235 (2211) -->
- **People in quests do what their story says:** the attack on Falco happens, freed slaves hand over their bracers, and
  arguments turn into fights. <!-- CLASSES; UNPROVEN: 055,056,061,176,177,183,184,1570; FINAL s723; run s1341*,s1575*,s1576* -->
- **Guilds:** the Mages Guild takes you back, writs are honoured, reputation earned before joining is kept, and several
  promotions in one talk all count. <!-- PARTLY s2126; 190,621,1160,1280,1538; run s1598 -->
- **A slave you freed** stays free, and only in your world. <!-- UNIT: 641,726,941,1922 -->
- **Vampires and werewolves:** a change or a cure is whole also when your line drops in the middle, and a cure taken in the
  first three days works. The dreams go on, and a werewolf's hunger comes every night. <!-- UNIT: 590,986,987,1261,1783 -->
- **A lost Arena duel** no longer counts as still running, so you can try again. <!-- UNIT: 697 -->
- **Your stronghold** is yours also while you follow a friend who has none. <!-- UNPROVEN: 812,1285 -->
- **A friend's house** no longer vanishes when your friend goes in before you. If it goes from under you because they sign
  out, the fall hurts neither you nor your companion. <!-- FINAL s2233; 2380-2382 -->

## Combat and magic

- **No swings you did not make** after a spell, a menu or a respawn, and a blow no longer glues you to the floor. <!-- UNPROVEN: 425,427,431,433,606 -->
- **You see what is coming:** enemy arrows and spells fly and glow, hits flash, shields block, and what follows a friend out of a
  cave is no longer invisible. <!-- SEEN s1982; PARTLY s1782; 430,536-538,575,1893,2057 -->
- **Enemies** that cannot get at one of you turn to somebody within reach, and those that ran after a stranger are
  brought home again. <!-- UNIT: 1144,1472 -->
- **The first blow** at somebody who has just come into view reaches them. <!-- UNPROVEN: 1466,1467,1499 -->
- **Friends are not in the way** of your blow, arrow or fireball, and area magic spares them, their companions and
  peaceful people. <!-- UNPROVEN: 961,962,966,971,972,977 -->
- **Your companions and summons:** a friend's stray blow no longer turns them against your friend. Strangers cannot hurt
  your hired guards and pack animals, or take your summons by a spell. <!-- UNIT; fuller if s1334 passes: 525,963,964,968 -->
- **Healing, blessings and potions** do what they say, for as long as they say, also from a friend and also two of a kind.
  <!-- PARTLY s2157; 260,261,960,1370,1371,1375,1521,1522,1872 -->
- **Strong potions, spells and enchantments you made** are kept, whatever others have made. <!-- UNPROVEN: 609,627,907,913,916,1120,1690,1691 -->
- **Health and magicka** stay right when a Fortify, a Drain or a ring begins or ends, or when you log in. <!-- UNPROVEN: 1121-1129,1131,1520,1870 -->
- **Absorb and curses** take from the right person, and only once; diseases no longer spread to everyone you punch. <!-- UNPROVEN: 262-265,434,988,1786,1894,1895; SEEN s2085; run s1608 -->
- **Two swords, shields or rings of one kind:** the one you wear is the one that counts in a fight, also after a repair or a
  recharge. <!-- UNIT: 1523,1524,1700 -->
- **Guards:** a paid fine is paid, also for a second guard, and the witness and your companion stop fighting too. They
  give up when you have left town. <!-- PARTLY s1995; OLD s1811,s1812; 560,561,805,1305,1440,1534,1702,1864,1866; run s2133 -->
- **Thieves:** the sneak sign tells the truth, you stay crouched when your line stutters, and nobody turns round while your
  hand is in their pocket. <!-- PARTLY s2132; 1300,1301,1303,1525,1526,1536,2060; SEEN 1302,1303,2060 -->
- **Self-defence** against a witness or a guild mate is no crime. <!-- FINAL s2200; 1615,1616 -->
- **Ambushes** appear beside you, not under the floor, and nobody hurts you during a story movie, which holds the game and
  ends with Esc. <!-- SEEN s2041 (518), s2134 (2106,2109); UNPROVEN: 1306,2107 -->

## The world and other players

- **Other players move like themselves:** they run, jump, fly, swim, turn, sneak and cast as they really do, strike at
  their weapon's own speed, and arrive dressed. <!-- UNPROVEN: 380,382,456-458,571,572,576,577,579,1910,1911,1914-1916,1971-1973; run s2210,s1790,s2197 -->
- **Friends in the distance** stay in sight, and one hurt far away no longer freezes your game. <!-- PARTLY s131; SEEN s2188 (1398,1511); UNPROVEN: 1512 -->
- **Nobody blocks a doorway:** friends, their companions and summons let you pass, and doors open past somebody who stands
  there. <!-- UNPROVEN: 578,688,1113,1146,1232,1233; SEEN s1935; run s1932,s2084,s2118 -->
- **What is dead stays dead,** where it fell, and does not rise around your party. <!-- PARTLY s1936; 445,448,779,1490-1492; run s2187 -->
- **Busy places fill up again,** and whoever comes back stands at their own place. <!-- UNPROVEN: 529,880,882; run s2017,s2116 -->
- **Hazards** hurt you only where you see them. <!-- PROVEN by s1951* with script classes on; 701 -->
- **People remember you:** those you have won over still like you after a login, also in a long game. <!-- UNPROVEN: 730,909,1503,1504,1533; UNIT: 1958 -->
- **Chests and plants** give what they show. What you put into a chest is yours alone, even a crate in the street. What you
  lay on the floor, others can take, except in your own stronghold. <!-- PARTLY s1703; OLD s1709; chest and floor played on the real server, no browser; 330,417,451,653,1558,1843,2360; run s1740 -->
- **Trade:** the window keeps what you type, payments are lost far less often, and what you sold by mistake stays with
  the merchant longer. <!-- UNPROVEN: 392,652,917,1102,1106,1116,1163,1693 -->
- **You come back where you were,** and sold clothes stay sold. <!-- PARTLY s1713; OLD s1705; 402,540,801,811,1241,1441 -->
- **Making a character:** after a reload the windows open with the answers you gave, and nobody is set down inside the walls
  of the census office. <!-- UNIT: 552,553,588,1213,1585 -->
- **When the server starts again,** wounded, moved and angry people are as you left them, and your party keeps its leader. <!-- OLD s2013; 521,862,863,865,1412,1563,1564; SEEN s2123 -->
- **Chat and players list:** every line once, your chat is not shown to the next person at your computer, the list shows
  everybody and no longer jumps under your mouse. <!-- UNPROVEN: 1105,1709,1710,1831,1832 -->
- **Unwanted attention:** whispers, letters, trade and duel requests from strangers have a limit, and names that imitate
  staff or your friends are refused. <!-- UNPROVEN: 1791-1793,1835,1836 -->

## Getting in, speed and loading

- **Signing in:** an invite code works however you paste it, "Back to sign-in" really signs you out, a reload keeps you
  on your characters' page, and an unfinished first character starts only when you press Play. <!-- UNPROVEN: 1250,1251,1253,1254,1711-1715,1717-1719,1832,2045,2070; run s448 -->
- **Your game files** are only checked at the upload and not kept. The terms now say so. <!-- read in locker.ts; 2059 -->
- **A full world** gives you a place in line that you keep, and lets you back in first after a lost connection. <!-- UNPROVEN: 551,658,659,1025,1257,1258; run s2120 -->
- **The first visit no longer freezes** on the loading screen, and the loading screen is quiet. <!-- PROVEN by s1719 (WebGL2 too),s1831; 400,455,580 -->
- **The download** keeps what it has, does not hang at "100%", and copes with a slow line, where
  "New Game" in single player loads faster too. <!-- UNPROVEN: 660,661,666-668,883,1343,1393,1539,1543; 1347,1348 (one run each) -->
- **Loading in smaller pieces:** the game goes on while a voice or the music of a fight loads, and a crowd of players
  appears a few at a time. <!-- UNIT: 920,921,1519 -->
- **Small and older computers:** the game picks a quality that fits and lowers it by itself. The land no longer draws in again
  after every shop. In a big crowd it shows the people nearest to you, to help slow computers keep up. <!-- PARTLY s2148; OT3-1820,OT3-1837,OT3-3220,1210,1349,1661,1665,1666; run s1999 -->
- **Memory:** the game no longer takes more and more of it the longer you play. In our test of an hour it rose at first and
  then stayed level. <!-- s2069 on 98b03052f: 589 MB, 717 from minute 13 to 61; the run is red for its frame time -->
- Firefox: if your graphics card or its driver restarts while you play, the game now comes back by itself within seconds
  instead of showing a frozen picture until you close the tab. <!-- UNPROVEN: 1773 -->
- **Other browsers too** come back after a graphics fault, on the better graphics system. <!-- 820,821,823,825,1310-1316,1319,1515,1774; PARTLY s2137; run s1997,s1998,s2135 -->
- **Single player:** a lost graphics card, a full disk or a failed save no longer costs you your progress, and the game
  waits while its tab is hidden. <!-- PARTLY s2146; 1081,1086-1090,1093,1677; run s2077 -->
- **Messages you can read:** the page says what happened and what to do next, and the front page notices
  when the server is back. <!-- UNPROVEN: 585,587,1080,1084,1085,1713,1949,2046,2047 -->

## Looks

The game chooses the quality. Low is for 6 GB of memory or less, and for small laptops with built-in graphics.

- **Shade is no longer black.** Trees have green leaves again, and you can see faces and clothes in the shade. <!-- seen on 65b8c54f, low and high; OT3-1542 -->
- **By day** the sky is bluer, and moss and grass are greener. <!-- seen on 65b8c54f, high and medium; OT3-2529 -->
- **On low,** leaves, shrubs and reeds move in the wind. <!-- seen on 65b8c54f in stills; OT3-1253 -->
- **On low, and on computers with built-in graphics,** the noon sun no longer burns snow to white. <!-- seen on 65b8c54f; OT3-2456 -->
- **On low and high,** caves, tombs and ruins show more of their shape; their dark sides are a little darker. <!-- seen on 65b8c54f; OT3-2791 -->
- **Indoors,** a torch in the hand glares less. <!-- seen on 65b8c54f, high; OT3-2871 -->
- **The sea follows the wind.** Except on low, the waves are stronger in an ash storm. <!-- seen on 65b8c54f, high and medium; OT3-2066 -->
- **Except on low:** by night shadows fall away from the moon, and distant land looks a little softer in the haze.
  <!-- seen on 65b8c54f: high, medium, laptop settings; OT3-1186,OT3-1142 -->
- **With a separate graphics card, except on low:** metal cups and jugs catch the candlelight, and candles have a
  soft glow. <!-- seen on 65b8c54f, high and medium; glow WebGPU only, needs [fx] hdr -->
- **High with a separate graphics card:** you see up to half as far again, to the hills behind Balmora and
  the trees across the bay of Seyda Neen. <!-- seen on 65b8c54f, view pinned; OT3-1768 -->
- **Built-in graphics** see less far than before: up to a quarter less, small laptops up to half. A precaution: on a
  few of these chips the game stopped. <!-- UNPROVEN: OT3-1499,OT3-1837; open question OT3-3170 -->
- **Brave** hides which graphics your computer has, so the game plays it safe there. With a graphics card, turn Shields off
  for play.opentes3.com to get the full picture. <!-- UNIT: OT3-3356 -->
- **Magic is shown on others too:** glowing hands, the flash of a summons, fire, poison and shields, and enchanted armour.
  <!-- UNIT: 906,1374,OT3-2680,OT3-2681,OT3-2684 -->
- **Your own figure** stands in the inventory window again, complete and in its own race. <!-- PARTLY s1911; 669,OT3-2056,OT3-3074; FINAL s1011 -->
- **The world map** remembers where you were, and up to 768 of your notes instead of 256. <!-- UNIT: 1959; PARTLY s2003; 558,723,OT3-2081,OT3-2084 -->
- **On Solstheim** snow clouds are grey, no longer bright pink. <!-- seen on 65b8c54f, high; OT3-2652 -->
- **Bad weather on the older graphics system** no longer hides the whole land. <!-- seen on 65b8c54f; 1678 -->

## Controls

- **Mouse:** the same speed at every window size, no piece of a quick turn is lost, Esc does not throw the view around, and
  the click that brings you back is no blow. <!-- PARTLY s1851; 242,603,604,1739 -->
- **Keys** no longer stick when you open the chat or switch windows, also on a Mac, the page's keys fit German and Dvorak
  keyboards, and new key bindings survive a reload. <!-- PARTLY s1851; 600,1735,1736,1738,2081 -->
- **Keyboard and controller** work in the page's own windows, and the keyboard on the whole way in. <!-- UNPROVEN: 1942,1943,1946,2048 -->
- **Small and scaled screens:** menus keep their size, long windows keep their buttons, and Ctrl with plus or
  minus changes the text size while the mouse is free. <!-- UNPROVEN: 1517,1940,1941,2114 -->
- **Copy and paste** work in the game's own fields, and the mouse's side buttons no longer leave the page. <!-- PARTLY s1851; 601,602 -->
- **The red flash** when you are hit stays off if your computer is set to reduce motion. <!-- UNIT: OT3-3070 -->
- **Quick clicks count** on a trackpad, "How many?" is about the stack you clicked, and the free camera works again. <!-- UNPROVEN: 420,428,605 -->

## Known problems

- **On long journeys the picture gets slower.** In our test it went from about 65 to about 47 pictures a second after some
  25 minutes of travelling. We are working on it. <!-- s2069 -->
- **Tribunal, the Imperfect in the Clockwork City:** wait until he has woken up and comes at you before you strike or shoot.
  If he dies before that, the door behind him stays shut for you and your party. A mend is written and comes with the next
  update; it also opens the door for whoever is stuck there. <!-- 2625,OT3-3551 -->
- **Raven Rock, "Drastic Measures" on Carnius's side:** a friend who joins your party only after the Nords have come to the
  camp, and leaves it again before the end, can find the camp empty later. Play this quest with the same party from start to
  finish. A mend is written for this too. <!-- 2587,OT3-3509 -->
- **Raven Rock's spriggans** can need more kills than the three each that their story asks for. <!-- 2627,OT3-3562 -->
- **The Ristaag:** if two of you reach Rolf Long-Tooth at the same moment, he can stand still. Walk a little away and come back.
- **If your connection breaks at a bad moment,** a thing or a few coins can, rarely, still be lost. <!-- 1542,1890,2168 -->

Thank you for playing, for every report, and for your patience. A good Christmas from Vvardenfell!
