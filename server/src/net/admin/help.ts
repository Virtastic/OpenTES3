// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Per-field help for the settings UI.
//
// Voice matches config.default.toml's own comments: say what it does AND why the default is
// what it is, in a sentence or two. An operator who has never read this codebase should be
// able to decide from the tooltip alone; one who has should not find it insulting.
//
// A field with no entry still renders and still saves, help is additive, never a gate.

export interface FieldHelp {
  text: string;
  /** Flip this carelessly and something breaks or opens up. Rendered with a warning. */
  danger?: string;
}

export const SECTION_HELP: Record<string, string> = {
  setup: 'The answers you gave in the setup wizard. They are shown here and changed there: '
    + 'each one decides something the wizard also DOES — '
    + 'what the generated proxy config and its certificate come from, what game files are '
    + 'expected — so retyping the record here would change the note and not the server. '
    + 'Re-run the wizard to change any of them.',
  server: 'Identity and size of this world: what players see in the browser and how many fit.',
  login: 'Who may create an account and what they must provide before they can play.',
  auth: 'Single sign-on providers. Players can use these instead of (or alongside) a password.',
  content: 'How strictly everyone\'s game files must match each other.',
  rules: 'Gameplay rules the server enforces: respawn, PvP, chat, difficulty.',
  economy: 'Loot and item-ownership rules, mostly relevant to public worlds where strangers meet.',
  sharing: 'Which parts of world progress are shared between players versus kept per-character.',
  time: 'How fast the in-game clock runs.',
  respawn: 'How soon ordinary hostiles come back, depending on how many characters use the cell.',
  cellReset: 'Scheduled wipes of cell contents, so looted areas eventually restock.',
  bounties: 'Daily guild contracts a party can complete together for gold.',
  festivals: 'Holidays on the in-game calendar, with a small gift for everyone in the world.',
  strongholds: 'How party members see each other\'s Great House strongholds.',
  worldEvents: 'Scheduled open-world events in a region that anyone nearby can join.',
  limits: 'Anti-cheat and anti-flood budgets. Mostly safe to leave alone.',
  moderation: 'Chat logging, the report inbox, and how long both are kept.',
  admin: 'Who owns this server and what the admin surfaces can do.',
  authority: 'How the server decides which peer simulates a cell. Diagnostics, rarely tuned.',
  locker: 'Per-player storage: savegames, and each player\'s own copy of Morrowind when they '
    + 'bring one. Backed by this server\'s disk or by S3. The shared game data and the mods you '
    + 'install are NOT here: the engine reads those as real files, so they stay on this machine.',
  renderer: 'Which graphics API browsers draw with. WebGL2 is the default and the fallback; WebGPU is rolled out per browser. Only matters when the served game build includes WebGPU. Takes effect after a restart; a file named webgpu-off next to config.toml switches WebGPU off at once.',
  metrics: 'Prometheus endpoint for external monitoring.',
  integrations: 'Optional third-party hooks. Off unless you configure them.',
  dev: 'Development and testing aids. Should be off on anything real.',
  notifications: 'Outgoing email and webhook alerts. Entirely optional, with no SMTP host set nothing is sent, and password recovery is simply not offered.',
  simPeer: 'The headless OpenMW the server runs itself to simulate NPCs.',
  aggro: 'Who an NPC fights when several players are on it: a threat table per NPC, earned by damage, healing and pulling. Takes effect when the world simulator restarts.',
  gateway: 'How this game finds the multiplayer server, and the credential it proves itself with. The multiplayer server fills it in for the world it starts.',
  worlds: 'How many games the multiplayer server may run at once, and the memory it may commit to them. Read by the multiplayer server only.',
};

export const HELP: Record<string, FieldHelp> = {
  // --- server ---------------------------------------------------------------------------
  'server.name': { text: 'Shown in the world browser and on the join screen.' },
  'server.motd': { text: 'Message of the day, shown in chat when a player joins.' },
  'server.maxPlayers': { text: 'Hard cap on simultaneous players. Each one costs memory, so raise it only as far as your box can carry.' },
  'server.holdJoinsLoopMs': { text: 'Newcomers wait in line while this server falls behind: its delay (p99, ms) over this for 30 seconds. 100 is a good mark. 0 = off.' },
  'server.password': {
    text: 'Not a join password, players never see this. It is the shared secret between the ' +
      'server and its own headless simulator, and it is generated for you on first start ' +
      '(kept in the data folder as "peer-password"). Leave it alone unless you have a reason.',
  },

  // --- login ----------------------------------------------------------------------------
  'login.allowRegistration': { text: 'Off means nobody new can sign up; existing accounts still work. Use the invite code for a closed group instead.' },
  'login.requireInvite': { text: 'On: a new player needs the invite code once, when their first sign-in creates the account. Existing accounts are never asked. The server generates the code; the Overview shows it, with the invite link and a button for a new one.' },
  'login.inviteHelpUrl': { text: 'Where a player without a code gets one (a Discord invite, say). Shown on the sign-in page. https links only.' },
  'content.serveToInvited': { text: 'On: accounts that came in with the invite code play from this server\'s own Morrowind files, with no upload. Off (the default): every player proves they own the game by uploading Morrowind.esm, Tribunal.esm and Bloodmoon.esm. Handing out the game has legal weight (docs/LEGAL.md).' },
  'content.serveToAll': { text: 'On: every signed-in account plays from this server\'s own Morrowind files, with no invite and no upload (the open beta). Uploading stays possible but is never asked for. Off (the default): only verified uploads, and invited accounts when the switch above is on, read them. Leave it on together with open sign-up, or every new player is sent to the upload. Handing out the game has legal weight (docs/LEGAL.md).' },
  // Not offered any more — a handle is always required (see DERIVED_FIELDS). Kept because the
  // wizard explains the same thing when it asks for the first account.
  'login.requireProfile': { text: 'Every player sets an email and a public username before entering the world. This is always on: the username is what other players see, and without one the only name the server has for somebody is their login identifier.' },
  'login.resumeWindowSec': { text: 'How long a dropped player may silently resume their session before they have to log in again.' },
  'login.allowHarnessAuth': {
    text: 'Test-only fixed-password login used by the automated browser harness.',
    danger: 'NEVER enable this on a server reachable from the internet. It is a login bypass, it exists so tests can skip authentication, and it will let anyone in.',
  },

  // --- auth -----------------------------------------------------------------------------
  'auth.allowPasswordLogin': { text: 'Whether players may sign in with a username and password held on this server. The setup wizard sets this from your sign-in choices.' },
  'auth.requireSso': {
    text: 'Force every player through a single sign-on provider; password sign-in is refused even for accounts that have one.',
    danger: 'With no working SSO provider configured, turning this on locks every player out of the game. Make sure at least one provider below has its keys filled in and works before flipping it.',
  },
  'auth.returnUrl': { text: 'Where the browser is sent after a successful sign-on. Leave empty to return to this server\'s own address.' },

  // --- notifications --------------------------------------------------------------------
  'notifications.smtpHost': { text: 'Your mail provider\'s SMTP server, e.g. smtp.fastmail.com. Empty means email is off, no reset links, no alerts, no errors.' },
  'notifications.smtpPort': { text: 'Almost always 465 (TLS from the start) or 587 (upgraded). Your provider\'s docs say which.' },
  'notifications.smtpUser': { text: 'The mailbox to send as, usually your full email address.' },
  'notifications.smtpPass': { text: 'That mailbox\'s password, or an app-specific password if your provider issues those (most do, and prefer them).' },
  'notifications.from': { text: 'The From address on outgoing mail. Many providers require it to match the account you send as.' },
  'notifications.to': { text: 'Where alert emails go, normally your own address. Password-reset mail ignores this and goes to the account that asked.' },
  'notifications.webhookUrl': { text: 'A Discord or Slack webhook URL. Events are posted to it as messages, an easy way to see bans and restarts in a channel you already read.' },
  'notifications.events': { text: 'Which events send an alert. Event names match the audit log, e.g. admin.action, admin.config_changed.' },

  'locker.accessKeyId': { text: 'The access key your storage provider issued for this bucket. Set it here; the environment variable S3_ACCESS_KEY_ID is only a fallback for deployments that inject it.' },
  'locker.secretAccessKey': { text: 'The secret that pairs with the access key. Masked once saved, so this page never shows it again.' },

  // --- content --------------------------------------------------------------------------
  'renderer.webgpu': {
    text: '"opt-in" (default): WebGL2, unless a player picks WebGPU in settings. "default": also the browser families listed below start on WebGPU. "off": everyone on WebGL2, saved WebGPU choices included. Any WebGPU failure falls back to WebGL2 by itself.',
  },
  'renderer.webgpuFor': {
    text: 'Browser families that start on WebGPU when the setting above is "default": chrome-desktop, chrome-android, edge, firefox, safari, other. Add one at a time, after the health report shows it doing no worse than WebGL2.',
  },
  'content.enforce': {
    text: 'Do all players have to be running the same game files? "names" (default) compares file names, sizes and load order. "strict" also compares checksums, catching a file that was edited in place, but refuses anyone whose client cannot report hashes. "off" disables the check entirely. This is a consistency check so everyone sees the same world, not an anti-cheat measure, and it is unrelated to content-table.json.',
  },
  'content.allowStockSwap': {
    text: 'Allow a mod from the mod manager to replace Morrowind.esm, Tribunal.esm, Bloodmoon.esm or their .bsa archives with a community-made copy. Off (default): a mod that ships a file with a stock name is left out of the load order entirely. On: tick "use instead of the stock file" on that mod. Everyone on this world then runs the replacement; players whose own copy differs are refused with a message naming the file. Saves made on stock data may not match a replacement that changes record ids.',
  },

  // --- rules / economy ------------------------------------------------------------------
  'rules.offlineDays': { text: 'The world\'s calendar runs on while a character is logged out, about 30 days for one real one. "world" (default): those days pass for that character too, so a hired mercenary\'s contract, a rented room or Corprus runs down overnight. "own": they do not, and "come back tomorrow" wants a day in the game. Friends\' calendars then differ by weeks. Going back to "world" is safe: days already saved stay saved.' },
  'rules.wolfDeathEndsNight': { text: 'A werewolf who dies comes back at a temple door in town, still a wolf until six in the morning, and everybody attacks. On: their own clock goes on to that morning (at most a little over nine hours; never back) and the game turns them back, unseen. Whoever is a wolf by the Ring of Hircine: to the hour at which the ring lets them go, six hours after it was used, or that hour of the next day if it is past. Only for players whose game is new enough. Turn it on together with rules.respawnGraceSeconds = 30, because they are a wolf among people for some seconds first. Off (default): as before.' },
  'rules.secondTry': { text: 'Falco Galenus dies in the attack the player was to guard him in (Raven Rock, CO_12). In the original one loads a saved game; here the East Empire Company\'s quests would be over for that player. On (default): two game hours after both attackers are dead he stands at his post again, and the quest goes on once. Five others whose death would end a quest for good come back as well, two game hours after they died: Unel Lloran (CO_10), Aldam Berendus (CO_Estate), Falura Llervu (B3_ZainabBride), Nartise Arobar (HR_ArobarKidnap) and Frelene Acques (HR_Stronghold). Whoever killed one of them on purpose has lost them. Off: they stay dead, and only staff can help.' },
  'rules.oldStepThings': { text: 'Before 4 December a friend who stood by was given a step of a quest, but not the thing that goes with it. At some steps of the three main quests nothing went on after that: the notes for Caius, Yagrum\'s boots for the potion, Wraithguard, three keys, the blade of Nerevar and its pieces, the piece for the weather machine, the skull for the Skaal. On (default): whoever still stands there, and by their own record never heard the line and has the thing nowhere, finds it in the pack at the next login, once. Off: only staff can give it.' },
  'rules.partyTarget': { text: 'Whose world a party sees where the leader has already killed somebody a friend\'s quest wants dead. "leader" (default) = the leader\'s, so that person stays dead for the friend while they are together. "needed" = the friend\'s, while they are there. "story" = also when the friend must still speak with somebody the leader\'s world no longer has. The default is how it has always been.' },
  'rules.partyKill': { text: 'Two friends have the same order to kill somebody, and one of them strikes. "shared" (default) = that person is dead for both. "needed" = the one who struck no blow keeps them alive in their own story while another quest of theirs still needs that person to speak.' },
  'rules.partyAway': { text: 'Friends of a party who are together but not with the leader. "own" (default) = each sees their own story, so one may fight somebody the other sees standing calm. "together" = they share one of their worlds, except whoever would lose somebody their own quest needs. Nobody\'s world changes in a fight, or before they have searched the one they came for, except when the leader joins them.' },
  'rules.partyFailure': { text: 'Two friends are on a quest that somebody must survive, and one of them kills that person. "shared" (default) = the quest has failed for both. "killer" = only for the one who did it. Set partyTarget to "needed" or "story" with it: otherwise a friend of a leader who killed finds the body whenever they are together.' },
  'rules.partyHoldSteps': { text: 'Two steps of Bloodmoon and one errand of the Imperial Cult (Adusamsi, for the Oracle) close another quest for good. On = a friend who has yet to do that other quest, or for the Oracle has yet to be sent, is not taken past them by the party and plays them in full. Off (default) = the party\'s step counts for everybody, as with all other steps.' },
  'rules.helperGold': { text: 'The gold for helping a friend with a quest step. "friend" (default) = paid for every friend who reaches the step, so six who take one quest together get 200 gold each. "step" = paid once for a step, however many reach it within ten minutes.' },
  'persist.stuckJournal': {
    text: 'Characters whose stored journal stands at one of the few steps a story cannot go on from. "report" (default) = the log names them and nothing is written. "apply" = their journal is put a step back at the next login, so the story can go on. "off" = not looked for.',
    danger: '"apply" changes stored characters. Read what "report" lists first, and have a backup.',
  },
  'persist.unreadDeaths': {
    text: 'Characters who killed somebody for a quest while their connection was silent, and never got the step for it. "report" (default) = the log counts them and nothing is written. "apply" = that death is shown to them once more when they are back in the place, and the quest goes on. "off" = not looked for.',
    danger: '"apply" changes stored characters. Read what "report" lists first, and have a backup.',
  },
  'rules.respawnInside': { text: 'The dead come back outside the last town door they went in by. On: behind that door instead when the outside would kill them again at once, which is a vampire while the sun is up, a bounty of 5000 or more (guards attack on sight) and a death close to that door. Never into the building they died in. Off by default.' },
  'persist.lostWalks': {
    text: 'Characters for whom somebody a quest sent off stands still for good, because the order fell into a lost connection (three people of Raven Rock). "report" (default) = the log names the characters with the old and the new number, and nothing is written. "apply" = the script\'s number is put one step back at the next login, and he is sent off again. "off" = not looked for.',
    danger: '"apply" changes stored characters. Read what "report" lists first, and have a backup.',
  },
  'economy.noDrop': { text: 'Named and unique NPCs drop nothing when killed. Intended for public worlds, where otherwise the first player to reach a unique item takes it from everyone forever.' },
  'economy.bindHandedOut': { text: 'Bind the 65 quest items the game only hands out and of which there is no other copy (Caius\'s package, the Morag Tong\'s writs, letters, deeds, a few keys): not dropped, sold, traded or mailed, as other quest items are not. One given away before can go back in a trade to a character who is on its quest. Off (default): as in the original, where a sold letter can be the end of a quest.' },
  'economy.refuseUnownedDrops': { text: 'Refuse an attempt to drop an item the server does not believe the player is holding. Off by default while the item-tracking path matures, expect occasional false refusals if you turn it on.' },
  'economy.merchantGoldCheck': { text: 'Merchant purse changes are accepted only from a player talking to that merchant, by an amount a barter could make, at a bounded rate. "enforce" (default) refuses the rest, "observe" only counts and logs them, "off" accepts any change.' },
  'economy.merchantPurse': { text: '"character" (default): each character has its own view of every merchant\'s purse, refilled every 24 game hours on that character\'s clock, so one player cannot drain a merchant for everyone. "shared": one purse per merchant for the whole world.' },
  'economy.restockingStays': { text: 'What a trader always has in stock (arrows, potions, ingredients, soul gems) stays on the shelf when somebody buys it, as in the original, so nobody finds it empty after a stranger: as much of it as was paid for. What a thief lifts still comes back after 24 game hours, and one-of goods as fixedStockRestockHours says. Off (default): bought goods are gone for everybody until 24 game hours are over.' },
  'economy.fixedStockRestockHours': { text: 'Game hours after which an item of a merchant\'s own first-seen stock that is not a restocking entry comes back once sold (default 72, three game days). Only the shortfall returns; quest and bound items and anything players sold in never do. 0 = sold once for the whole world.' },
  'respawn.busyHours': { text: 'Game hours after which an ordinary content actor (a cave bandit, a guard) comes back in a cell that busyVisitors characters use. A cell one character uses keeps vanilla\'s 72; the delay falls in a straight line between. 72 turns the rule off. Levelled-list creatures are not paced yet.' },
  'respawn.busyVisitors': { text: 'How many distinct characters must have entered a cell (outdoors: it or a neighbour) within windowHours for busyHours to apply.' },
  'respawn.windowHours': { text: 'How long ago (game hours) an entry into a cell still counts as traffic.' },
  'respawn.killerHoldHours': { text: 'A due respawn waits while a character that fought the actor is still in the cell, for at most this many game hours. 0 = no wait.' },
  'rules.strayMonstersGoHome': { text: 'An enemy led far away (more than 7168 units, or through a door) and left there goes back to where its fight began, a minute after its last foe is gone and out of sight of players. Off (default): it stays where it was left, for everybody.' },
  'rules.fightsOverBorders': { text: 'A private fight outdoors goes on when its player steps over the border into the next cell, and whoever stands there in that player\'s own story can see, chase and strike them. Nobody meets anybody of somebody else\'s story. Off (default): the opponent goes calm at the border until the player comes back.' },
  'rules.homeThingsApart': { text: 'What somebody lays down in a stronghold or in the factor\'s estate is seen only by the owner of that home and the party members visiting them; the owner may take what a guest left. Whoever laid a thing down goes on seeing it there, alone or as anybody\'s guest, and whoever takes it first has it. Somebody passing by sees only their own things there. Things laid down before go to whoever laid them down. Off (default): everybody who has such a home sees everybody\'s things, and each can be taken only by whoever laid it down.' },
  'rules.forgivenLineMs': { text: 'Milliseconds there and back, 100 to 600. A player whose line is slow strikes at where an enemy was a moment ago. With this set, a blow of a player whose line takes 100 ms or more, as this server measures it, also lands if the enemy stood in reach at that moment, and an arrow, a bolt or a thrown weapon strikes whom it strikes on that player\'s screen; a slower line than this is forgiven only this much. Never against other players, never more than 256 units from where the enemy is now. A wall between the player and the enemy stops the blow; a shot is stopped by a wall on its way, but an enemy who has stepped behind one since the player saw them is still struck. 0 (default): off.' },
  'rules.respawnGraceSeconds': { text: 'How many real seconds after a respawn no NPC or creature starts a fight with the player by itself (default 5, at most 60). Longer than 5, it also ends as soon as the player strikes, casts something hostile or takes something.' },
  'rules.deathEndsAggro': { text: 'On (default): an enemy that was fighting a player when that player died is done with them and does not attack them again by itself, however long they stay. It is over when the player attacks it, when they go away (another room, or far off outdoors) and come back, and when the enemy dies. Other enemies attack as before, that enemy still fights everybody else, a guard still comes to arrest, and a fight a quest orders still begins. Off: it attacks again once respawnGraceSeconds are over.' },
  'economy.refuseUnownedPuts': { text: 'Refuse selling or putting into a merchant an item the server does not believe the player holds (or an unknown record). Off: count and log only.' },
  'economy.redeclareCheck': { text: 'The redeclare dupe: an item that left a player\'s pack by a trade, a drop or a put (or a sale into a merchant) and is then declared back with no server-seen way back. "observe" (default) lets it land and counts it (omwmp_item_redeclared_total); "enforce" refuses it and flags the account; "off" records nothing. Move to enforce only after a playtest shows no honest redeclares.' },
  'economy.containTrade': { text: 'Accounts that are quarantined cannot trade with other players, as they cannot drop or put items. (New accounts on probation can, since OT3-1102.)' },

  // --- sharing --------------------------------------------------------------------------
  'sharing.map': { text: 'Share explored map territory.' },
  'sharing.regressAllowlist': { text: 'Quest ids allowed to move BACKWARDS. Most quests only ever advance, so a lower stage arriving is normally a bug and is ignored; list the exceptions here.' },
  'sharing.worldGlobals': { text: 'Quest globals that belong to the world rather than to each character. Everything not listed here is kept per-character.' },

  // --- time / cellReset -----------------------------------------------------------
  'time.scale': { text: 'Game seconds per real second. 30 is Morrowind\'s own default; 0 freezes the clock so time only moves when someone rests.' },
  'cellReset.cells': { text: 'Cells wiped on a schedule, containers restocked, doors and objects reset. Empty means nothing is ever reset.' },
  'cellReset.intervalSec': { text: 'How often the cells listed above are reset. Default is three days.' },
  'bounties.enabled': { text: 'Post one Fighters Guild, Morag Tong and Thieves Guild contract each day. Off by default because it pays gold.' },
  'bounties.requireMembership': { text: 'Only members of a guild progress and are paid for its contract. Off lets anyone take any guild\'s work.' },
  'strongholds.guestView': { text: 'A party member visiting the owner\'s stronghold sees the owner\'s chests and items and cannot take from them. Off gives every visitor their own copy, as everywhere else.' },
  'worldEvents.enabled': { text: 'Run blight storms, Daedric incursions and Sixth House raids on a schedule. Off by default: they spawn hostile creatures next to players and pay gold.' },
  'worldEvents.intervalMin': { text: 'Real minutes between one event starting and the next.' },
  'worldEvents.durationMin': { text: 'How long an event lasts before rewards are paid.' },
  'worldEvents.minPlayers': { text: 'How many players must be in a region for an event to start there.' },
  'worldEvents.threshold': { text: 'Contribution needed for the reward: 3 per kill, 1 per kill seen, 1 per minute in the region.' },
  'worldEvents.rewardGold': { text: 'Gold paid to each player who reached the threshold.' },
  'worldEvents.spawnCount': { text: 'Creatures spawned beside each of up to four players when an event starts (1 to 10).' },
  'worldEvents.kinds': { text: 'Which events run, in rotation: blight, daedric, sixthhouse.' },
  'worldEvents.spawns': { text: 'Replace an event\'s creatures, as kind=recordId,recordId.' },
  'festivals.enabled': { text: 'Celebrate the New Life Festival, Heart\'s Day and the Witches Festival on their in-game dates. Off by default because the gifts are free items.' },
  'festivals.giftGold': { text: 'Gold added to each festival gift. 0 gives the item alone.' },
  'festivals.dates': { text: 'Move a festival to another date, as id=month/day with months 1 to 12 (ids: newlife, heartsday, witches).' },
  'bounties.goldPerContract': { text: 'Gold each eligible party member gets when a contract is done (once per guild per day).' },

  // --- limits ---------------------------------------------------------------------------
  'limits.maxConnsPerIp': { text: 'Simultaneous connections allowed from one address. Raise it if several people play from one household and get refused.' },
  'limits.loginPerMinPerIp': { text: 'Login and registration attempts allowed per address per minute. This is your brute-force budget, lower is safer, too low locks out a household sharing an address.' },
  'limits.trustedProxies': {
    text: 'Further reverse proxies (addresses or CIDRs) in front of the server, beyond the one it talks to directly. Needed behind two proxies, or every player shares one address.',
    danger: 'List only networks that carry nothing but your own proxies. A listed address can name any client address it likes.',
  },
  'limits.cdnClientIpHeader': {
    text: 'A CDN\'s client-address header, such as cf-connecting-ip. Read only when the request came from an address in CDN ranges through the trusted proxies.',
    danger: 'Only useful when the origin is firewalled so that nothing but the CDN reaches it.',
  },
  'limits.cdnRanges': { text: 'The CDN\'s own address ranges (CIDRs), as it publishes them. Required with the CDN header.' },
  'limits.msgsPerSec': { text: 'General per-player message budget. Anti-flood tuning; the default is measured, not guessed.' },
  'limits.moveMsgsPerSec': { text: 'Movement-update budget per player. Lowering it makes other players look choppy.' },
  'limits.farTravelPerMin': { text: 'How often a player may jump between non-adjacent outdoor cells before it is treated as teleport cheating.' },
  'limits.maxMsgBytes': { text: 'Largest single message accepted from a client.' },
  'limits.mwdataMbit': {
    text: 'At most this many Mbit/s for all game file downloads together, shared fairly between the people who download. 0 = no ceiling. For a rush of newcomers: it leaves the rest of the server\'s line to the game. The engine itself (15 MB a visitor) is sent by the web container and is not counted.',
    danger: 'Too low and newcomers wait very long: keep at least 1 Mbit/s for every place in the world. While the server runs, a file mwdata-mbit in the data folder with a number in it counts instead.',
  },
  'limits.helloTimeoutMs': { text: 'How long a freshly connected client has to identify itself before being dropped.' },

  // --- moderation -----------------------------------------------------------------------
  'moderation.chatLog': { text: 'Keep a durable chat log and a report inbox on disk. Needed for the chat-history tool in the console; check your local privacy obligations before enabling it on a public server.' },
  'moderation.retentionDays': { text: 'How many days of chat logs and reports to keep. 0 keeps only today.' },
  'moderation.contextLines': { text: 'How many recent chat lines get attached to a player report, so a moderator can see what led up to it.' },

  // --- admin ----------------------------------------------------------------------------
  'admin.owners': { text: 'Accounts promoted to in-game owner (rank 3) on every boot. This is separate from dashboard access, which is set per account under Accounts.' },
  'admin.allowConsole': {
    text: 'Allow the /console command, which runs script on a player\'s machine.',
    danger: 'This is the most powerful thing on the server. It is owner-only and every use is logged, but if you do not need it, turning it off removes the capability entirely.',
  },
  'admin.dashboardToken': {
    // Said "full owner rights" and "full-access", which stopped being true when the token was
    // downgraded to moderator (see net/admin/auth.ts: it is documented as covering what the
    // old dashboard did, and copies of it live in cron jobs, so owner was too much power to
    // hand a secret people already treat as low-privilege). Overstating a risk is its own
    // problem: help nobody can verify is help nobody believes.
    text: 'Shared bearer token for scripted access to the admin API. It acts as a moderator with no account behind it, so treat it as a password and rotate it if it leaks. Leave it empty unless you are automating something.',
    danger: 'A non-empty value here is a standing moderator credential that bypasses accounts and two-factor. It cannot change settings or add accounts, but it can act on players. Prefer a real account with a role.',
  },

  // --- setup: what the WIZARD asks, and what each answer commits you to -------------------
  //
  // These were settings-page fields until the deployment shape became wizard-owned, so nothing
  // renders them today (helpFor only decorates rendered fields). Kept because the text is the
  // clearest statement of what each answer costs, and the wizard asks exactly these questions:
  // it belongs next to them, not deleted because one consumer went away.
  'setup.domain': {
    text: 'The domain name players reach this server on. Setting it rewrites the generated reverse proxy config (data/caddy), and a proxy that reads it fetches a real certificate within seconds, with nothing to restart. The hosted OpenTES3 stack is fronted by its own Caddy and does not read it. Leave it empty for local network use, which keeps the self-signed certificate and the browser warning that comes with it.',
  },
  'setup.hosting': {
    text: '"public" gets a real certificate for your domain and serves HTTPS on 443. "internal" serves plain HTTP on the port below, for playing on this machine or for putting your own reverse proxy, tunnel or load balancer in front. Choosing internal clears the domain, since there is nothing for a certificate authority to check.',
    danger: 'Browsers only allow the shared memory the engine needs on a secure address. http://localhost counts as secure and https:// anything counts, but plain http:// to an IP or hostname does not, and players reaching an internal server that way get "browser not supported". Put HTTPS in front of it, or use public hosting with a domain.',
  },
  'setup.httpPort': {
    text: 'The port the bundled proxy listens on for internal hosting. Change it if something else on this machine already has port 80, or if you forward a different one. Only a proxy that reads the generated Caddyfile (data/caddy) uses it; the hosted OpenTES3 stack is fronted by its own Caddy and ignores it. Ignored for public hosting, which is 443.',
  },
  'setup.deploymentMode': {
    text: 'Always "multiplayer": this server runs one shared world. Any other value refuses to boot.',
  },
  'setup.contentProfile': {
    text: 'Which edition the game data check expects: "morrowind", "expansions" (Tribunal and Bloodmoon), or "tamriel-rebuilt". It sets what the Game data page treats as missing.',
  },

  // --- authority ------------------------------------------------------------------------
  'authority.rttProbeSec': { text: 'How often the server pings whoever holds a cell, to notice when they go quiet.' },
  'authority.reviewSec': { text: 'How often held cells are re-checked for liveness.' },
  'authority.actorSilenceSec': { text: 'How long a cell may hold NPCs without sending any movement before it is reported as stalled.' },

  // --- locker ---------------------------------------------------------------------------
  'locker.enabled': {
    text: 'Whether players may store anything on this server: their own copy of Morrowind, and their savegames. Off means uploads are refused and saves stay in the browser, which is a complete way to play — it just does not follow them to another machine. Everything below only matters while this is on.',
  },
  'locker.endpoint': { text: 'S3-compatible endpoint (Cloudflare R2, AWS, Backblaze, MinIO). Leave empty to store uploads on this server\'s own disk instead.' },
  'locker.bucket': { text: 'Bucket name for S3 storage.' },
  'locker.region': { text: 'Bucket region. Cloudflare R2 uses "auto".' },
  'locker.maxBytesPerAccount': { text: 'What one player\'s uploads may hold on this server\'s disk, stored and in flight. Only the three ESMs are uploaded, and only until they are checked; 256 MiB is the ceiling.' },
  'locker.maxSaveBytesPerAccount': { text: 'Separate budget per player for savegames.' },
  'locker.acceptByNameAndSize': { text: 'Accept an uploaded file whose checksum is unknown when its name and size match a known retail file. Turning this off requires an exact checksum match, which rejects legitimately different regional releases.' },
  'locker.publicBase': { text: 'Public URL players\' browsers should use to reach files stored on this server\'s disk. Only needed when not using S3.' },

  // --- metrics / integrations / dev ------------------------------------------------------
  'metrics.enabled': { text: 'Expose /metrics in Prometheus format for external monitoring. The dashboard\'s own metrics page does not need this, it reads the same counters directly.' },
  'metrics.token': { text: 'Bearer token required to read /metrics. While empty, the endpoint answers 404 rather than 401, so its existence is not advertised.' },
  'integrations.attioApiKey': { text: 'Attio CRM key. Empty means nothing is ever sent anywhere.' },
  'integrations.attioBaseUrl': { text: 'Attio API base URL. Change only for a self-hosted or regional endpoint.' },
  'dev.bots': {
    text: 'Spawn fake players for load testing.',
    danger: 'Leave this off on a real server, bots consume player slots and appear to everyone as real players.',
  },

  // --- simPeer / gateway / worlds --------------------------------------------------------
  'simPeer.binary': { text: 'Path to the headless OpenMW binary the server runs to simulate NPCs. Without a working sim peer, NPCs are simulated by a player\'s browser instead.' },
  'simPeer.startCell': { text: 'Cell the sim peer loads into first.' },
  'simPeer.maxPeers': { text: 'Most sim peers to run at once. Each is a full OpenMW process, so this is a memory ceiling as much as a count.' },
  'simPeer.idleReapMs': { text: 'Shut down a sim peer whose area has had no players for this long.' },
  'gateway.url': { text: 'Where this game finds the multiplayer server. The multiplayer server sets it for the world it starts; it is empty only when a world server runs alone (tests, the capacity soak).' },
  'gateway.serverToken': {
    text: 'Shared secret proving a world process belongs to this platform. Generated automatically; you should not normally set it by hand.',
    danger: 'Changing this breaks the trust between the gateway and every world it runs until they all agree again.',
  },
  'worlds.maxWorlds': { text: 'Multiplayer server only: hard ceiling on games running at once.' },
  'worlds.memBudgetMb': { text: 'Multiplayer server only: total memory it may commit to games and their sim peers. 0 disables the memory governor.' },
  'worlds.idleReapSec': { text: 'Multiplayer server only: how long an empty game is kept running before it is stopped. 0 means the default, two minutes.' },
};

export function helpFor(section: string, key: string): FieldHelp | undefined {
  return HELP[`${section}.${key}`];
}
