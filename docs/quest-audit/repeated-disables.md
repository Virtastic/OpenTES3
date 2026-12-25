# Scripts that hide something again on a new page

The bridges of the Puzzle Canal (finding 886) and Azura (finding 1410) were lost because a script on a new page had
forgotten what it had done. This is the list of the scripts whose first frame, from nothing, repeats a `Disable`: 48 of them, on
things that are placed in the world. The question for each: can it close something for good?

- **Returning** is the character who signs in again, with script classes off, as live. The page then keeps only the
  memories the server names. With classes on every memory is kept, and it is on the page before the script runs (1390).
- **Friend:** a `Disable` that hangs on no quest stage is never shared with a party (read in the code, `sharedEffect`, not played for each). The scripts that share one do it by
  the stage, as the quest means it. So no script of this list closes anything for a friend, but for those named under *Real*.
- `server/test/repeateddisable1410.test.ts` plays all 104 such scripts that have a `Disable` anywhere (these 48 and 56 more)
  with random lives, once with the page kept and once with a new page. A lasting difference must be in a script whose memory is
  kept, or in the test's list of harmless ones with the reason. The page and the world are modelled.

## Real: closed or lost something for good

| script | what | returning | friend | cure, test |
|---|---|---|---|---|
| puzzlecanal | the bridges | lost | the leader's page took them away | 886, 1390; canalway886, fromzero1390 |
| azuraend | Azura and the ending | lost | lost | 1410; azurawakes1410 |
| tribend | Azura and Tribunal's ending | lost | lost | 1410; azurawakes1410 |
| colonychestmaryn | gives five raw ebony again | gives again | own page only | 1390; fromzero1390 |
| glenmorilravencave | gives the ring again | gives again | own page only | 1391; fromzero1390 |
| ulfgarghostscript | gives the ring again | gives again | own page only | 1391; fromzero1390 |
| werestatue1script, werestatue2script | the statues of the maze stand again | come again | own page only | 887, 1391; hiddenonce887 |
| colony_door_uryn | Uryn's door is locked again | locked again | own page only | 1411; fromzero1390 |

## Memory kept, nothing lasting without it either

lorkhanheart, spymasterscript, rockslide, weatherpowerscript.

## Memory not kept with classes off, a lasting difference, read and harmless

| script | why |
|---|---|
| alen_note, oddrumorscript | the note was picked up, and the character's own row says it is gone |
| wolfenderinnocent | shown again at a stage at which it is shown anyway |
| glenmorilwitchcave | the witch appears again at stage 30, at which she is there |
| chargenclassnpc | only while a character is made; a finished one is sealed (OT3-724) |
| ignatiusscript | `BotFix` is given back with the locals of the other rooms: his machines are there again |
| therdon2script | Therdon's `change` is given back before the room (117) |
| barassscript | the lamps of the chambers are right again at stage 100, or when the night begins again |
| dilbornscript | a line in the journal of a quest that is over |

## Memory not kept with classes off, right again by themselves

ajirareports, baladascenturion, dreamerworkerscript, eb_pestscript, nchuleftingthwrong1, nchuleftingthwrong2, ringazurascript,
telaserodisable, ahnianote, cryptboulderscript, fab_attack_1, gavisscript, ilnoriscript, irano_note, ovisscript,
waterstate_torchdisable, waterstate_torchenable, bm_bloodskal_creatures, cariusgonescript, colony_first_boat, colonyaldam,
colonyconstans, colonyveresa, glenmorilraven, glenmorilwitchaltar, oddfridfind.

They may do something once more (a greeting, a walk, a sound). None hides, shows, locks or gives anything that stays.

## Outside the 48, found by the wider test, read and harmless

colonyuryn (walks his round again at CO_6a 40, ten more ebony in his own pack), sadrifight (arrows in his own pack), colonybaro
(the stage that would show him again comes with his own death), colonywolfkill (can only write a stage it has reached).

The other direction, a script that waits until it finds its object hidden, is in
[finding 1414](../sp-with-friends/1414-two-doors-in-one-place.md).

## Scripts on things a character carries

Checked on 2026-12-23, no defect. 136 scripts sit on something that can be carried; 24 repeat something when they start from nothing.

- Their memory is kept since finding 594: the page files it every 5 s, and a login gives it back while the scripts are still held.
  That a login gives it back in time was read in `restoregate.lua`, `global.lua` and `quests.lua`, not played in a browser.
- All 136 were played in the model with random lives. With the memory given back nothing is different. Without it three are:
  `alen_note` and `oddrumorscript` (above) and `fallingscript` (the helper under the falling man is hidden).
- Still open, and small: a page lost within 5 s of picking the thing up has filed nothing yet. For Bolrin's client list (`clientscript`)
  that means Audenian Valius's disposition falls by 30 a second time. Two copies of one scripted thing are not filed either;
  none of the 24 has two copies of one id in the world, but for the torches of the Mournhold sewers.
