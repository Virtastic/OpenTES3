# Where our picture and sound differ from the original by mistake (passes 333 to 336)

OT3-1065, notes only, 2026-12-23. The records of all three retail games and all 7,481 meshes were read by script and held against our code,
to find what a normal desktop OpenMW shows and we do not. Changes made on purpose are not faults and are not here. The first half of this search,
the names and numbers in `openmw.cfg`, is pass 332: [`names-that-must-exist.md`](names-that-must-exist.md).

**How sure.** *Read*: in the code. *Counted*: from the retail files. **Nothing on this page has been seen in the game yet.**

## The pattern: what gets lost between the server's game and the screen

Online, people and creatures live in one game without a screen (the peer). What a player sees are copies: they stand and walk where the peer says, and
their own will is switched off. So something goes wrong without any error message in four cases:

1. **It was started by the will of the body**, and nobody sends it. (Gestures.)
2. **It was decided once "for the player"**, and the peer's own player is a dummy that stands outdoors at one spot, in Seyda Neen or where the
   first player was. (Torches.)

3. **What a body does to itself is taken for something done to it** by somebody else, on the way in. (Ghosts.)
4. **What happened before you came is played as if it happened now.** (The dead, pass 334; open doors and running spells, pass 335; friends, pass 336.)

Single player has none of them.

## What was lost, and is mended

All three are committed on `ot3-fan-hf15scen` for the build of 23 December, 12:00 UTC.

| what | who sees it | how many | mend | proof |
|---|---|---|---|---|
| **Nobody made a gesture while standing**: no stretching, looking round or scratching; the dancers in Suran stood still. **Creatures were silent too**: their growls, moans and squeaks are part of these movements | everybody online, everywhere, all the time | chances for gestures: 3,270 of 3,441 placed people, 1,020 of 1,357 creatures; 842 of those creatures have sounds in them | OT3-2663, `0d85cd789` (engine, page, server list). Off with `?idlegestures=0`, or live through `[fx] off` | unit tests; s2571 not yet run |
| **Torches by the wrong place**: at night people held one in lit shops; guards in dark mines had none by day; rain at the dummy's spot put out every torch on the island, rain where one stood did not | everybody online | 294 placed people carry a light: 170 indoors where the original never lights it, 25 in dark places, 99 outdoors | OT3-2669, `5a0abba91` (peer) | unit test; s2170 (Caldera Mine by day, South Wall Cornerclub at night), not yet run |
| **Dwemer ghosts almost solid**: 0.9 instead of 0.4, shield and weapon 1.0 | everybody online, in Dwemer ruins | 60 levelled spots can roll one | OT3-2670, `1a3e7ce24` (engine) | unit test |

**Not wrong: ancestor ghosts.** They lost the same ability, but their mesh is see-through by itself (0.45 against 0.5). My first message about the ghosts
said tombs too; that was before I had read the mesh.

**The cost of the gestures:** 0.6 to 0.9 dice rolls a frame for 40 people at 60 fps, at most 15.6 in one frame (computed). The frame time on low has not been measured.

## Found in pass 336: two mends, merged on 23 December

All *read*, not seen in the game. An engine build only.

| what a player sees | who, where | mend | how to see it |
|---|---|---|---|
| **A friend who already lies dead falls and cries once more** before whoever arrives; so does the body from a friend's private fight. A friend below 35 health who comes into view flinches with a thud | everybody online | OT3-2718, `3fdd23b4c`. Getting up again is safe: the engine goes through the same steps as after a fall | a friend dies, you reload the page beside them |
| **Who throws a star or a knife still holds it while it flies.** In the original the hand is empty for about 0.4 s | everybody who watches a friend or an enemy throw | OT3-2733, `74963e327`; OT3-2705 fetches the next one | a friend throws stars |

**Left over.** An NPC wounded before you came can still flinch once: its first report cannot be told from a real first blow.

**The memories of scripts, sent on arrival, start nothing again.** Scripts of the world run on the server's side, and values that belong to a character come back as values. But a page runs a cell's scripts
for about one round trip before the values are there, with everything at zero. *Counted:* 118 placed scripts can show, say or ask something from zero; nearly all of them also need the player close by, a companion or a quest stage.

## Found in pass 335: four mends, merged on 23 December

All *read*, none seen in the game. An engine build only.

| what a player sees | who, where | mend | how to see it |
|---|---|---|---|
| **Archers aim level**, whatever they shoot at: the arrow leaves at an angle to the bow. The shot also stops at the release: the arm drops at once, a crossbow is never loaded again and has no bolt after the first shot | friends and enemies with bow, crossbow or thrown weapon; your own shot is right | OT3-2705, `14e3cdc88` (engine C++ and client Lua) | a friend shoots at a cliff racer; an enemy with a crossbow shoots twice |
| **Doors somebody left open swing open by themselves**, with their sound, before everybody who arrives | everybody online. 1,128 doors can swing, 1,115 of them in 410 interiors (counted). The server keeps an open door for good | OT3-2695, `12e0cbd41` (engine C++ and client Lua). Within 192 units of the player the door swings as before, so that nobody is stuck in it | open a door, leave, reload, come back |
| **The water in Mournhold's open-air places has no sun on it**: no glint, no light in the depth, and lamps mirrored as if under a roof | everybody, single player too. Five cells: they are interiors with a sky (counted) | OT3-2699, `0cdc0d3ff` (engine C++). **Our own change for water under a roof did this**, it asked only "interior?" | Mournhold, Godsreach, by the water at noon |
| **Spells already running are cast again** before whoever arrives (flash and sound), and a friend who was levitating before you came has no shimmer | everybody online; seldom | OT3-2714, `05d903446` (client Lua) | a friend levitates, you reload the page |

A run that shows the dead and the doors: s2187, built from [`harness-the-dead-lie-there.md`](harness-the-dead-lie-there.md), not yet run.

## Found in pass 334: four mends, merged on 23 December

All *read*, none seen in the game. Each has a test that fails without it. All need an engine build, none a new server or peer. Nothing is drawn or computed while nothing happens.

| what a player sees | who, where | mend | how to see it |
|---|---|---|---|
| **The dead die again.** After a page load, or on coming to a place where a friend has fought, everybody recorded dead stands for a moment, cries out and falls. For an essential person the message about their death can come again. The original shows them lying there | everybody online, wherever somebody died; not on walking back within one visit | OT3-2679, `ot3-2679-the-dead-lie-there.diff` (engine C++ and client Lua) | kill somebody, reload the page beside the body, watch the first two seconds |
| **Summoned creatures come and go without their flash of light** | everybody online, the caster too | OT3-2680, `ot3-2680-summon-flash.diff` (client Lua) | summon a scamp, wait until it goes |
| **A friend's potion, healing or strengthening lands unseen and unheard.** Only six effects were shown landing on others, besides the lasting glows | everybody who plays with a friend | OT3-2684, `ot3-2684-own-spell-lands.diff` (client Lua) | a friend drinks a healing potion beside you |
| **No glow on a caster's hands, and only the first casting picture of a spell with several effects** (left over from finding 538) | friends and enemies on your screen; your own cast is right | OT3-2681, `ot3-2681-cast-hands.diff` (client Lua) | a friend casts any spell |

**How a summon is recognised.** The client is only told "a creature was placed" and "a creature is gone". *Counted* in the three ESMs: the Summon effects make 19 creatures with records of
their own. None is placed in a cell or stands in a levelled list; no script and no line of dialogue creates one (two scripts ask for the souls of three of them in gems). So the record alone tells. Two of the 22 settings
(`sMagicCreature04ID`, `05ID`) name no creature.

**What the drafts leave.** One that was there before you came gets no flash. When two players' quest worlds meet or part, a summon that appears or goes for that reason does flash.
Effects shorter than about a tenth of a second (a cure, a dispel) can still be missed. A spell another player casts on a friend is not shown twice: the copy shows a landing only for a potion, food, or a spell it saw that friend cast in the last 5 seconds.

## What is left

| what | who sees it | state |
|---|---|---|
| **A werewolf's wide view is missing** in first person: `General_Werewolf_FOV` (100) is in no `openmw.cfg`, so the wolf keeps the normal view. Adding the line is not enough: with it, `RenderingManager::getFieldOfView` answers 1 instead of 100 (a slip in OpenMW itself), and scripts that ask for the view get that | players who are werewolves | OT3-2665, low, after the release: the setting in both `openmw.cfg` files, and the one word in the function |
| **The flash round a friend who arrives by Divine or Almsivi Intervention** (`VFX_Summon_end`). *Corrected in pass 335:* the original shows it only for the two Interventions and only where they arrive. Recall has none, and nobody has one where they leave | whoever stands at the temple or shrine | OT3-2696, low, after the release: it needs the mover's page and the server, not only a few lines on the watcher's side |
| **Solstheim's six standing stones ring again**, once in a session, after their ritual is done: the one script of the 118 above without a further condition | whoever comes back there | OT3-2726, low, after the release: hold a cell's scripts until its record has come, for a second at most, as the server's side does (`awaitedrecord.hpp`) |
| **Colour-changing meshes share one colour**: two copies of the same mesh show the state of whichever moved last | six meshes have such a colour change (counted) | OT3-1540, open |
| **A door moved by a world script** reaches the screen after it has come to rest, as one turn; a `PlaySound` without a place is heard only by who caused it | 22 doors and gates | as designed (OT3-307); not a fault |

## Low, in the first ten minutes: Seyda Neen and Balmora

The page's settings for low, against OpenMW's own (read). Ranked by how visible.

| # | what differs | how much | by mistake? |
|---|---|---|---|
| 1 | **People are drawn only to 3,072 units** (43 m); OpenMW has 7,168 | counted from standing places I chose, walls and people hidden by scripts not taken out: at Balmora's silt strider 9 of the 15 people within 7,168 units are missing, by the river 11 of 16, in the high town 9 of 12. In Seyda Neen 3 or 4 of 13 | no: each person costs 20 to 25 draws. [`actors-low-tier-pop-in.md`](actors-low-tier-pop-in.md), rebuild step 3. **It is the largest difference on low, and largest in Balmora** |
| 2 | people snap from one movement into the next | every person | no, original behaviour; OT3-2570 can ease it |
| 3 | sky and ground a little paler | every view outdoors | known, OT3-2529 (`?daycolour=1`) |
| 4 | dark rooms are lifted: least brightness 0.25 instead of 0.08 | every dark room, on every tier | on purpose |
| 5 | shadows end at 512 units, and houses cast none | outdoors | on purpose; OpenMW draws none unless asked |
| 6 | nothing is lost on low alone among signs, lamps and banners: Balmora's 37 swinging street lamps and its banners, and the creaking boats of Seyda Neen, run on the page itself | - | in order |

I found no new mistake that is only on low. The three above are the same on every tier.

## In order (read or counted; no fault found)

- **Scripts that animate, move or sound:** of the 31 retail scripts that play an animation 28 run on the page and one on both sides; the two left to the peer belong to nothing that is placed.
  Floats, signs and levers too. The 120 Sixth House bells and the world's doors run on the peer, and their sounds and turns are sent (`scriptfx.lua`, OT3-307).
- **People:** heads that follow you, idle remarks, greetings and shouts; steps and swimming come from the copy's own movement. No retail person sits or lies because of a script.
- **Meshes:** none of the 7,481 uses a picture-flipping controller, stencil or its own fog. Dark maps (22 meshes), glow maps (18), moving textures (50), changing transparency (51) are read on both renderers.
- **Records:** no reference to a missing file besides the retail games' own gaps (20,902 checked). Light flags mean here what they mean in OpenMW; no lamp has radius 0. Blood has the three types of the records.
- **Water indoors:** both ways of storing its height are read. **Settings:** no default of OpenMW was changed in `settings-default.cfg`.
- **Unchanged from OpenMW's own code:** spell effects on bodies (`effectmanager`), weapons in the hand, rings on water, summoning looks (two lines).

- **Spell effects:** all 141 name shapes that exist (cast, bolt, hit, area). **A friend who is a vampire** has the face of one: the spell is sent with the looks (`global.lua`, OT3-649).

**Added by pass 334** (*read*, or *counted* where it says so):

- **Other players' bodies.** Race, sex, head and hair are sent; height and weight follow from the race. Hair under a helmet is hidden by OpenMW's own rule. Every one of the ten races has its two vampire heads,
  no body part lacks its mesh (counted). A copy of a Khajiit or Argonian has the skeleton with a tail and their feet.
- **Werewolves.** One body, four parts, all there (counted); a friend's change of form is set on the body that stands there. Claws are the wolf's own hands.
- **First person.** OpenMW's own code for arms, shield and weapon; ours adds only that the arms do not sink into walls (OT3-1185). Every race has its hands (counted).
- **Spells.** Colours and particles come from the records, in flight as well. A made item's enchantment is sent before the item, so it glows in its own colour on other screens.
- **Sun and moons.** The path of the sun and the phases are OpenMW's code; the server sets the days passed together with the hour, so all players see the same moons. Bloodmoon's red moon is each player's own (finding 728).
- **Blood.** Type from the record, pictures from the settings.

**Added by pass 335** (*read*):

- **Repeating textures in a shared picture (atlas): cannot happen in ours.** Only shapes whose texture coordinates all lie between 0 and 1 are packed, without a moving texture, and the edges are filled by the texture's own rule. *Not checked:* the
  packs of the optional download (Project Atlas), which were packed by others.
- **Arrows, bolts and spells in flight** from others are drawn as copies (OT3-517). **What people wear** is sent by record and put on by OpenMW's own code, so robes cover armour as they should.
- **Weather** is shared by region, also its changes; whoever comes later gets the present state. Lightning differs from player to player (OT3-1693, known).
- **Things a script moves** turn in the time the peer's script took (finding 731).

**Added by pass 336** (*read*, or *counted* where it says so):

- **Banners:** `outsidebanner` (134 placed, *counted*) throws its dice anew every frame on each page. Nothing has to be sent. **At a cell border** banners and fires stand still or are missing beyond the loaded cells and start when the cell comes in:
  known, [`paging-lamps-banners-beyond-active-grid.md`](paging-lamps-banners-beyond-active-grid.md).
- **A container a friend is emptying:** every take is sent and applied to the open one (`MP_ContainerUpdate`). No retail archive has an opening movement for containers (*counted*: the name `containeropen` is in none), so there is no picture to miss.
- **Animals and people that flee:** the server's side decides and moves them; their cry is sent like every other line (`ActorSay`).

## The tools

`~/opentes3-work/gfx-diffs-combined/tools-pass333/`: readers for ESM, NIF and KF files, and one script for each count above. `tools-pass334/`: `summons.py`, `summon_scripts.py` (who is a summon), `looks.py` (races, vampire heads, first-person hands, wolf parts, scripts that change the moon or the form). `tools-pass335/rooms.py`: interiors with a sky, swinging doors, and doors and people of one cell. `tools-pass336/fromzero.py`: scripts that show something with all values at zero.
