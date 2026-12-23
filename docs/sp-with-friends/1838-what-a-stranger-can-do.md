# 1838: what one stranger can do to somebody who only wants to play (23 December 2026)

Read from the code on the integration tip of that morning plus 1835 to 1837; the acts were not tried in a running game. "Gone with" is
what the victim has to do. **Block** is: O, Players, Block on the row, three presses. It ends whispers, spoken lines, letters,
invitations, trades and duels, both ways and without telling the other. It does not hide the other's body, summons or light. Muting is the same path.

| What they do | Does it work? | What stops it (`server/src/core` unless named) | Gone with | What the owner sees |
|---|---|---|---|---|
| Stand in a doorway or on a quest person | no | players pass through each other (`[rules] playerCollision = "off"`), companions and summons too (1146, 1233); NPCs get by (1232) | nothing to do | nothing |
| Keep a quest person or a merchant talking | no | any number may talk to one person at once; the time somebody walking is held up is capped (`quests.ts` `parkAllowed`), idle talks end after 5 minutes | nothing to do | log `quests.dialogue_not_parked` |
| Lead monsters to you | **yes** | nothing, by decision (OT3-418). What stays behind goes home only with 1796, which waits on a branch, switched off | leave; Report | Reports |
| Kill the merchant or quest person you need | no | a player's blow makes a private copy; the original stands (`mp/forkrule.lua`, `phase/fork.ts`); quest targets that fight anybody are back in about 4 minutes, or at once for whoever needs them (1470) | nothing to do | `/refstate` names the killer |
| Rob them | **yes**, ordinary things | one pocket for everybody, filled again after 72 game hours, about 2.4 hours; quest things and keys are there once for each character (783) | wait | nothing |
| Kill one of the 71 traders who attack on sight (strongholds, caves) | **yes**, for 12 to 72 game hours | the pace of [respawn] (OT3-641) | wait, or another trader | `/refstate` |
| Empty a chest or a shelf | no | per character (OT3-82, OT3-165) | nothing to do | nothing |
| Empty a merchant's purse | no | per character (`[economy] merchantPurse`) | nothing to do | nothing |
| Buy a merchant's single pieces, again and again | **yes** | they are back after 72 game hours, about 2.4 hours (`worldstate.ts` `restockFixedStock`); what restocks is back after 24 | wait, or another merchant | nothing of its own |
| Take what you lay down | **yes**, except in a stronghold (330) | first come, first served (`worldstate.ts`, `ObjectTakeRequest`) | trade, or a letter with the thing in it | log only |
| Hit you, cast on you, your companion or your pet | no | no hurt between players without a duel both accepted (`plugins/builtin/pvp.ts`); magic on companions and summons 962, 964, 1615, 1616; kind spells in spite 1790, 1794 | nothing to do | log of refused hits |
| Invitations to a party, a friendship, a fellowship | a few | same person once in 30 s; 10 sent in 10 minutes; 6 from strangers per person (`social.ts` `spamRefused`) | leave it, or Block on the card | log `social.spam_refused` |
| Trades and duels | a few, since 1836 | three unanswered in 10 minutes from one account (`askpatience.ts`); none while you fight or have a window open | N, or Block | log `trade.refused`, `pvp.duel_refused` |
| Letters | a few | five from one stranger in the box (1792) | throw them away; Block | log `mail.sent` |
| Whispers, spoken lines, emotes | a few, since 1835 | six whispers, then one in 20 s; 20 spoken lines, then one in 2 s (`chat.ts`) | Mute or Block | `/chatlog`; log `chat.whisper_refused`, `chat.near_refused` |
| Flood a channel everybody hears | a few | eight lines, then one in 2 s (`chat.ts` `wideRefusal`) | Mute | `/chatlog`, `/mute` |
| Foul names | partly | character names are letters only, handles letters and digits; reserved words and staff words are refused (657, 1791); no list of foul words | Block hides nothing over the head; Report | Reports, `/handle`, `/rename` |
| Look-alike names, invisible letters | no | 1791; no other letters are allowed at all (`accounts.ts` `USERNAME_RE`, `CHARACTER_NAME_RE`) | nothing to do | nothing |
| A fellowship called "Staff" | no | 1793 | nothing to do | nothing |
| Follow you with a torch or summons | **yes** | summons are not solid and end with their spell; your screen lights the nearest lights only | leave | nothing |
| Fill a place with dropped things | hardly | 100 per account and 500 per place, the fullest account's oldest goes first (653); 120 a minute; only where one stands | nothing to do | log `world.litter_expired` |
| Fill it with corpses | hardly | 32 private bodies per place; the others go with the world clock | nothing to do | nothing |
| Sit in a full world, away from the keyboard | **yes** | nothing: `[limits] afkKickMin` is 0; newcomers wait in line | wait | the player list, `/kick` |

## Questions for the maintainer (rules of the game; nothing was changed)

1. **Somebody idle in a full world.** Recommended: `[limits] afkKickMin = 30` for the opening, which needs no new build. It also sends
   away the idle when there is room; "only while somebody waits in line" would be fairer and is a small change for after Christmas.
2. **What you lay down belongs to whoever is first.** Recommended: leave it so, as in any shared world; trade and letters are the safe
   ways. If it is to be protected: two minutes for the one who dropped it and their party.
3. **Leading monsters.** Decided (OT3-418). Recommended: look at the reports of the first week, then at 1796.
4. **A blocked person is still seen.** Recommended: leave it; somebody nobody can see but who fights beside you is worse.
5. **Words in whispers from strangers are not filtered**, those in public channels are (OT3-185 says a whisper is between people who
   chose each other; with a stranger it is not). Recommended: filter them for strangers, after Christmas.
