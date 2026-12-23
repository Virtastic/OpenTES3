# The fights of the quest matrix that a test hook decided

State of 2026-12-23 (OT3-2308). In these steps the matrix wrote the outcome of a fight instead of fighting it, so a passed row
proved the stage and not the fight. "Now" says what the plans do since then; "Real fight" names the scenario that fights it with
blows through the sim peer. No scenario or plan in the "Now" column has been run in a browser since the change, unless a run is named.

| fight | stage | now | real fight |
|---|---|---|---|
| Karrod, Helseth's champion | tr_champion 80 | hook (`KarrodBeaten` 1) | s714 (passed on an earlier build), s1748, s2061 |
| the seven werewolves outside the Skaal village | bm_skaalattack 20 | the plan kills all seven | s723 (passed on an earlier build), s2062 |
| the two in the Greathall | bm_skaalattack 30 | the plan kills both | s723, s2185 |
| the call to arms, and the villager's word | bm_skaalattack 10, 95 | hook (`SkaalAttack` 1 and 3); no fight of their own | s723 plays 10 |
| Ulfgar the Unending | bm_brodirgrove 90 | the plan wounds him to below 50 points, where his script speaks | none; s1745 stops at 60 |
| the rieklings around the Good Beast | bm_beasts 30 | the plan kills the five | none; s729 and s1747 set the stage |
| the bear itself, healed | bm_beasts 50 | the plan goes to it unhurt; nobody heals it | none |
| the Dark Brotherhood's assassin | tr_dbattack 10 | hook: he comes only to a sleeper | s2060 kills him, s458 plays the sleep (passed on an earlier build) |
| Trebonius Artorius in the Arena | mg_guildmaster 100 | the plan kills him in the pit; that the duel has begun is a hook (`DuelActive`) | s496 (passed on an earlier build), s1597 |
| Varus Vantinius in the Arena | il_grandmaster 100 | the same | s496, s1942 |
| Jeanne's ghost | eb_bone 90 | the way with the bone in her chest is a plan of `--endings` (eb_bone+90): the plan lays the bone there and kills the ghost | none |
| Sanvyn Llethri | va_vamprich 65 | hook: he yields when the character has lost half their health | s1755 |
| Ahnia | ms_scrollsales 40, 50 | the plan kills her and picks up her note | none; s1453 stops at 20 |
| Denegor | ms_bouncer 30, 40 | the plan knocks him down, then kills him | none; s1453 stops at 20 |
| Tirvel Balen | co_9a 50 or 60 | the plan kills them; either stage is right | none; s2123 plays Hroldar at 70 to 80 |
| Hroldar the Strange, with fists | co_2 50 | the plan beats him; the local is written only when his script does not answer | none |
| the five smugglers | bm_smugglers 97 | the plan kills all five | none; s1743 leaves them out |
| the eight trolls and Krish | bm_frostgiant2 70 | the plan kills all nine | s1885 |
| the ten frost atronachs | bm_draugr 80 | the plan kills them | none |
| Helseth's three assassins | tr_assassins 90 | the plan kills them | s2061 |
| the ten rats | eb_pest 35 | the plan kills them | none |
| the innocent, killed twice | bm_wolfgiver 120 | no plan reaches it | s1465 |
| the twelve hunters of Skaalara's tombs | bm_ceremony2 50 | hook: most of them are placed by a script near the character | s1221 (passed on an earlier build), s2032 |
| the werewolves of the ristaag | bm_bearhunt1 70 | hook, for the same reason | s2066 |
| the ten Skaal trackers | bm_bearhunt2 30 | hook, for the same reason | s2204 (new, not run yet); s1462 and s1885 begin after it |
| Dagoth Fovon, Delvam Andarys | tt_hassour 50, tt_mawia 50 | hook | none possible: the same in the original, see docs/FULLGAME-COVERAGE.md |

A row with "none" has only the plan to fight it: if the row passes in the matrix, look for "WENT to ... it wrote" in it; "set by quest:" there
means the script did not answer and the stage was written after all.
