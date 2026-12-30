# Stages a script or a line asks for with "equal to", and a friend's credit

Asked for in OT3-3506, after the Ristaag hunt (BM_BearHunt1): a script there waits for exactly 45 and exactly 60. A friend whom the party carried
past one of them was left with a hunt that stood still. This page is the list of every other place of that kind in the three games, with a verdict.

**How it was made:** every script of Morrowind, Tribunal and Bloodmoon that compares a journal index with `==`, `=`, or through a variable of its own.
Tests for 0 (not begun) are left out: nobody is credited back to 0. Read by hand, on 24 and 25 December 2026, **nothing played**. Lines of dialogue
that ask for an exact stage have their own part [below](#lines-of-dialogue-that-ask-for-an-exact-stage).

**What decides:** credit is written to a friend stage by stage, while they are near the writer. A script that asks for nothing but the stage has
run by then, or the server shows its people itself. Only a script that asks for something more (its own count, a distance, an hour, a thing in the pack)
can be passed over.

**Should credit wait at such a stage?** No. The friend would stand still whenever their own script has nothing to do there, and that is nearly always.
Each of the few real cases gets its own mend.

## Stops for good

| Quest | Stage | What the script waits for | What the friend loses | Mended by |
|---|---|---|---|---|
| CO_13a "Drastic Measures" (Raven Rock, Carnius's side) | 10 | the hour, 20:00 to 22:00 | Toralf and his five men never come; 25 to 40 need them | finding [2587](../sp-with-friends/2587-the-nords-came-while-i-was-away.md); who is stuck gets them at the next login |
| MS_Performers "A Star is Born" (Mournhold) | 30 | the player on the mark within fifteen seconds | the friend "misses the cue" (150): no play, no pay | finding [2588](../sp-with-friends/2588-my-cue-came-with-my-friends.md): 30 is each one's own. Who has 150 keeps it |

## Loses something

| Quest | Stage | What happens | What heals it |
|---|---|---|---|
| BM_BearHunt1, the Ristaag (main quest of Bloodmoon) | 45, 60 | trackerScript stands still. Left alone, the hunt is lost the next morning (105), and with it Summon Bear | the repair at the next login (finding [2126](../sp-with-friends/2126-the-ristaag-after-a-login.md), OT3-3506). While playing on: nothing yet; a draft waits for after the release |
| BM_WildHunt, Hircine's question (main quest of Bloodmoon) | 82 | he begins only when the player is within 512 units at 82. A friend who stood further off is carried on by the leader's 85, and their own Hircine never asks | the next login (finding [1458](../sp-with-friends/1458-hircine-never-asked-again.md)). Not lifted while playing: whoever stood beside the leader would be asked twice |

## Was real, and is mended already

| Quest | Stage | Finding |
|---|---|---|
| BM_Beasts, BM_Earth, BM_Sun, BM_Trees, BM_Water, BM_Wind: the stones | 40, 50, 70 | [2124](../sp-with-friends/2124-the-friends-stone-never-answered.md) |
| BM_Draugr, the force field | 70, 90 | [2320](../sp-with-friends/2320-the-scene-ended-while-the-server-was-away.md) |
| DA_Malacath | 60 | [1618](../sp-with-friends/1618-malacath-forgot-whom-he-had-sent.md), 2124 |
| DA_Mehrunes | 20, 30 | [1850](../sp-with-friends/1850-mehrunes-dagon-asked-once.md) |
| MS_Adulterer, Taren's walk | 10 | [1457](../sp-with-friends/1457-taren-andoren-gone-after-a-login.md) |
| EB_Bone | 30, 50 | not credited, or each one's own: [1851](../sp-with-friends/1851-a-friends-mistake-was-mine-too.md), 2294, 2300 |
| The sixteen Morag Tong writs (MT_Writ...) | 80, 100 | 2371 |

## Only odd, or nothing at all

| Why it is harmless | Quests and stages |
|---|---|
| Each fighter's own duel: the stage stays until the opponent is dead | B5_VenimHort 30, HR_Archmaster 50, HR_CowardDisgrace 50, HH_BeroSupport 50, IL_GrandMaster 10, MG_Guildmaster 50 |
| Each one's own already (a journey, a dream, the body of a vampire or a werewolf) | TR_Champion 20, 70; TT_SanctusShrine 20, 100; MS_VampireCure 30, 40; VA_VampAmulet 30 to 50; VA_VampCountess 50 to 70; VA_VampCurse 70, 90; VA_VampHunter 90 to 110; BM_BearHunt2 50; BM_Ceremony2 50; BM_FrostGiant2 100 (the dreams) |
| The script asks for nothing beside the stage, so it has run, or the server writes it | A2_4_MiloGone 20; BM_Bloodskal01 10; BM_BrodirGrove 90, 100; BM_Draugr 80; BM_FrostGiant1 30, 80; BM_FrostGiant2 10, 50, 70; BM_MeadHall 20, 40, 70, 110; BM_Missionary 100; BM_SkaalAttack 10; BM_Trial 100, 105; BM_Tymvaul 100; BM_WolfGiver 10, 30; CO_1 20; CO_2 10, 40; CO_6 20, 40; CO_6a 40; CO_7 40; CO_8 10, 30; CO_8a 10, 30; CO_9a 10, 20; CO_10 60, 120; CO_13 40; CO_Estate 30; DA_Azura 10; DA_Boethiah 70; MS_BadPets 110; MS_BarbarianBook 110, 200; MS_ClutterCollector 10 to 50; MS_CrimsonPlague 30 to 170; MS_EstateSale 80; MS_Thief 40; MS_Warlords_a 35; MS_WhiteGuar 50; TG_BitterBribe; TR_Assassins 85; TR_ShrineDead 50 |
| Its last stage, or an ending: there is nothing behind it to be carried to | A2_2_6thHouse 50; BM_Smugglers 100; the stones at 100; C3_DestroyDagoth 20, 50; TR_SothaSil 100; CO_9 60, 110; CO_12 110 and CO_12a 50 (the colony's days) |
| Only opens the quest's own next step, and credit is past that | A2_3_CorprusSafe 100; A2_4_MiloPrisonSafe 100; A1_7HuleeyaInformant 15; BM_Ceremony1 20; BM_Earth 10, 20; BM_Sun 30; BM_Water 10, 50; BM_Beasts 10, 40; BM_WildHunt 25, 30, 62, 85; DA_Azura 20, 25; DA_Mephala 40, 50; DA_MolagBal 20; DA_Sheogorath 60; EB_Bone 80; EB_Invisible 70, 100; IL_RescueHermit 25; MS_FargothRing 100; MS_Lookout 20, 30; MS_ScrollSales 30 to 40; MV_RichPilgrim 20 to 60; MV_StrayedPilgrim 26, 29; MV_WanderingPilgrim 30; MV_SlaveMule 102; MV_CultistVictim 50; Romance_Ahnassi 33; TT_MaarGan 50; TT_MountKand |
| A clock or a count of the player's own, which goes on by itself or has a later way in | A2_6_Incarnate 1; CO_12 10, 20; CO_12a 20, 30, 40; CO_13a 20, 30, 40; HT_EddieAmulet and HT_EddieRing 50, 70; MS_HolyElf 30 to 200; MS_JobHunt 1; MS_MatchMaker 100 to 118; MS_Natural 10, 15, 25; MS_Performers 10; TR_DBAttack 10 |
| A small thing is missed: a word, a liking, a fight less | FG_CorprusStalker 30 (Berwen's praise and 20 liking); MS_Summoner 20 (the daedra of Velas Manor; the quest ends without them); MS_Bouncer |

## Lines of dialogue that ask for an exact stage

The same question for what people say: a line comes only at exactly stage n, a friend's credit carries somebody past n, and the line never comes for
them. 1,359 lines in 235 quests ask for an exact stage. 440 of them, in 135 quests, do something (write a stage, give, take, open a topic, set
somebody walking) and can be passed over by credit. Read on 25 December 2026 out of the game's files and the quest tables, **nothing played**.

**Nothing new stops for good.** The places where a missed line does hold somebody up were found before:

| Quest | Stage | What was missed | The mend |
|---|---|---|---|
| A1_6_AddhiranirrInformant (Caius's three informants, main quest) | 45 | Caius counts the three only at exactly 45 | [2586](../sp-with-friends/2586-seven-more-answers-that-were-mine-too.md) |
| BM_CursedCaptain and BM_SadSeer (Geilir and the skull, a side quest) | 30 | Geilir asks for the skull only while the captain's quest is at 30 or below: a friend carried to 40 cannot do BM_SadSeer | [1604](../sp-with-friends/1604-lost-by-credit-alone.md), behind `[rules] partyHoldSteps`, which is **off** by default: without it this one still stands |
| The Morag Tong writs | 80 | the guard takes the writ only at 80, or at 100 | [2371](../sp-with-friends/2371-the-writ-the-guard-did-not-take.md) |
| Every question with answers (EB_Pest, EB_Deed, MS_WhiteGuar, MV_CultistVictim, MV_TraderLate, BM_Morale, BM_Trial and others) | the stage of the question | the menu never opened for the friend | [436](../sp-with-friends/436-unanswered-choice-menu-lost.md): it is handed on |

**Something small is lost** (left as it is: the lone player misses it in the same way by going on too fast):

| Quest | Stage | What |
|---|---|---|
| BM_MeadHall | 100 | Bereditte's history of Thirsk with the player in it, once 110 or 120 is reached before she is spoken to |
| B3_ZainabBride | 47 | Falura's word about "my bridegroom". Without that topic she never writes 55, and Kaushad's wedding shirt goes with it. The naming (50) does not need it |
| BM_CursedCaptain | 30 | Thormoor's liking |
| BM_Airship_a | 10 | one entry in the journal |

**What was asked of the tables, and what came out:**

| Question | Places | Answer |
|---|---|---|
| Is there, at every stage credit can bring somebody to, still a line that goes on? | 269 without a plain one | a script goes on by itself (the part above), an open question is handed on (436), it is an ending, or the game has nothing behind it for anybody |
| Can another quest no longer be begun or go on, because a line of it asks for a passed stage of this one? | 64 | the informants and Geilir (above), side stories of the Imperial Cult's collections that end with the collection, the second witch's gift (BM_WolfGiver_a), which nothing asks for after 80, and rumours |
| Is a topic that is needed later taught only by a passed line? | 8 | Falura (above); in the other seven the topic is not needed on that road, comes with the credited stage, or comes with the question that is handed on |
| Does a later line ask for a value that only a passed line sets? | 23 set in dialogue alone | each has a line for the other value too (Korst Wind-Eye about Aesliip), counts on from its own start (Pemenie), is the player's own bet, or comes with the credited stage |
| Does somebody who should follow have no line for it any more? | 21 people | they walk with whoever led them, and an escort left behind waits and follows again ([414](../sp-with-friends/414-abandoned-escort-never-follows-again.md)); for some the walk is over by then |
| Is a thing handed over by a passed line needed later? | none left out | the tables hand on every thing a line gives together with its own stage (never gold) |

What this part does not see: a speaker who has only a goodbye left because of another quest. That was searched for in 1604 (BM_CariusGone). Disposition and rank
are in the next part.

Gold for a hand-in is each one's own by the rule, so a line that only pays (the stock certificates of Raven Rock, Hrisskar's share) is not in the lists.

## What the next step asks for besides the stage

A friend is given a stage, but the next line or script asks for something the stage alone does not bring. For each stage that credit can give: what does
the original give the player on the way there, does credit give the friend the same, and does the next step need it? Read on 25 December 2026 out of the
game's files and the quest tables, **nothing played**.

**One stops for good:**

| Quest | Stage | What was missed | The mend |
|---|---|---|---|
| EB_TradeSpy ("The Price List", Ebonheart, a side quest) | 30 | the letter in the chest, the only copy in the three games: it was laid into the writer's chest only | [2589](../sp-with-friends/2589-the-price-list-in-my-friends-chest.md) |

**What was asked, and what came out:**

| Asked for by the next step | Verdict | Why |
|---|---|---|
| A topic | nothing stops, one small loss | the topics of a stage's lines are handed on, those a script adds come with the stages too or are taught by several lines. Left out: Falura's "my bridegroom" (above) |
| A thing in the pack, given with a stage | nothing stops | handed on, never gold |
| A thing in the pack, given by a line without a stage | nothing stops | Vivec's plans (CX_BackPath), Baren Alen's land deed (HH_ReplaceDocs) and Vedam Dren's stronghold deed: those lines have no upper stage, and the friend can ask for themselves |
| A thing laid into a chest or a person's pack | one stop: the letter (above) | what goes into a pack is what the writer handed over, or dress; nothing asks for it later |
| A rank or a faction | nothing stops | whoever is on the quest met the terms of its first line. Later lines that ask for more are another ending or the player's own advancement. A rank or a faction given with a stage is handed on (088, 1801, 1855, 2370) |
| Liking (disposition) | only odd | many later lines ask for more than the first did (Divayth Fyr 50, Gothren 80, Dinara Othrelas 95, several guild hand-ins 30), and what a line adds on the way is not handed on. The friend can persuade or bribe |
| A number of the story or of a script | nothing stops | each character's own, counted by the friend's own scripts, or handed on. The chests and people where it did matter are mended: 129, 130, 495, 498, 499, 727, 2465 |
| Somebody dead | nothing stops | handed on with the stage ([1800](../sp-with-friends/1800-counted-dead-with-the-stage.md)), or alive in the friend's own world and theirs to kill |
| A spell | nothing stops | handed on; the bodies of the vampire and the werewolf are each one's own (110) |
| Somebody there to speak to | nothing new | whom a stage shows is shown to the friend (676, 717, 1001, 2205, 2587). Whom a script takes away leaves at the end of their errand. Geilir is 1604 (above) |

What stays each player's own by the rules, and may hold a friend back for a while as it would alone: level, clothes, sex, reputation.

## The same as one reckoning

`server/tools/quest-ends.ts` asks it of every quest at once: two friends, every state either can get into with what credit hands on today, and whether each can
finish alone from there. It prints the dead ends only, with the shortest way into them. `server/test/questends.test.ts` holds it to the two that were found by
reading (CO_13a 20 and EB_TradeSpy 30): named without their mends, not with them. **Written, not run**: there is no result yet, neither good nor bad. What it cannot
see stands at its head (other quests, liking, rank, variables, a greeting that ends the talk, and more), so each dead end it names is to be read first.
A quest it cannot finish for a player alone it cannot judge for two either: it prints those by name, and with `--gaps` the single stages of the others. **Only a
quest that is judged, has no dead end and stands in neither list is clean**, and for this tree's credit only: the Christmas release has neither 2587 nor 2589.

    npx tsx tools/quest-ends.ts <Data Files> --part main      (then faction, then side)

## What this list cannot say

It is a reading. A verdict of "harmless" says that no way was found in which the friend is held up, not that somebody has walked it. The scenes with
a script of several steps (Hircine's Hall, the Ristaag, the play, the six Nords) are worth a run with two players each.
