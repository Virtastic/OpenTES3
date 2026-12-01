<!--
FOR THE COORDINATOR, NOT FOR PLAYERS. Delete this block before publishing.

Range: 17eabffd (live since 2026-11-28) .. 73ca34a1 (142 commits). Add anything committed after
73ca34a1 that the release head carries.

PENDING VERIFICATION: nothing below is proven on the release head yet. Every item needs the
release head's bake, full sweep and 40-list gate pair (docs/GATE-EVIDENCE-V2.md, "Still open for
the release (OT3-998)"). Per item, what exists today and what must pass:
- Invite-only playtest (OT3-1058, maintainer 2026-12-01; supersedes the 2026-11-30 open beta,
  OT3-161 / OT3-1011): requireInvite = true and serveToInvited = true stay, serveToAll stays
  off, and the live config gains [login] inviteHelpUrl = the Discord invite (ff7a4478 shows
  "Need an invite code? Join our Discord and ask there."; play-front-door test). Needs the live
  config change and the CDN purge (docs/RELEASE-2026-11-30.md sections 3 and 6). Never put the
  invite code itself in these notes: it is given on the Discord.
- Distant land (OT3-811, 8ccab4e9 / 723db3f8 / 8b7f24ac + the part-2 fix): 8b7f24ac alone did not
  cure it (s992 on 73ca34a1 still drew black land on WebGL2). The part-2 fix gives each composite
  pass its osg_ModelViewMatrix uniform (it read the zero matrix). Unproven until s989 reports no
  black land in Balmora and Vivec on WebGL2 and its composite counts read 0 black.
- Ash storm and blight (OT3-1009, e3f26191): in the 1d7e11cf gate's images, but no scenario has
  shown an ash storm arriving since the fix. s1000's ash and blight views must pass.
- Shore and reflections (OT3-1014 b64cd039, OT3-1016 ae8be414): both after 1d7e11cf, unproven
  (s1001, s989 shore shots). OT3-1016 is visible only with reflection detail above the web
  default (0, sky only): the line about it says so; drop it if that is too fine for players.
- Sun glare (OT3-925, 2a66582d + adf1250c): look925 FAILED on b7c67860 before the fix; on by
  default since 2a66582d, unproven (s990 look925).
- Fog (OT3-958, ef1a9c1f + 83a7b96c): ef1a9c1f (the value) is in the 0ed264dd sweep and the
  1d7e11cf gate; 83a7b96c is comments and tests only. Confirm s990's thick-weather shots on the
  release head (the ash storm only reaches its fog once OT3-1009 lets the transition finish).
- Flora and meshes (OT3-964 e88c2d30 / 4197f93b, OT3-214 886c73fb, OT3-1015 73ca34a1): 4197f93b,
  886c73fb and 73ca34a1 are after 1d7e11cf; unproven (s990 look964 before/after; a sweep with the
  new mesh list on the peer too).
- Followers (OT3-1002 cf731fa2: s340 PASS on 1d7e11cf and gate 2 of 2; OT3-1004 c9f10ecd and
  OT3-1006 92c7856c / 8057311f: after 1d7e11cf or failed there, unproven; s340, s992).
- Social and HUD (OT3-976 833e1eaf, OT3-971 595a29c1, OT3-296, OT3-996 16e91b2e): in the
  0ed264dd full sweep and s874; re-confirm on the release head.
- "Other fixes": items 965-975/991/992 (soul gems, wear, charge) need s1030, which has not run.
  OT3-977/981/980/988/990/978/986/985/999 were in the 0ed264dd sweep or the 1d7e11cf gate.
WebGPU: stays opt-in (OT3-258 switch, [renderer] webgpu = "opt-in"). Not mentioned below. If the
release exposes it to players, add a line; otherwise leave it out.
-->

# OpenTES3 update: 30 November 2026

## The 2.0 playtest: invite-only

- **Invite only, for now.** Morrowind Online 2.0 is an invite-only playtest. Invite codes are
  given on our Discord (https://discord.gg/PzFfDkbSue). You enter the code once, the first time
  you sign in, and the sign-in page points you to the Discord if you do not have one yet.
- **Nothing to install or upload.** Invited players get the complete game from our server:
  Morrowind, Tribunal and Bloodmoon, with their music, voices and video. It plays in your
  browser. If you uploaded your files before, nothing changes for you.
- Sign-in (Google or Discord) and the minimum age of 13 are unchanged. Single player works as
  before, and gets the fixes to the world below too.

## The world looks right

- **The distant land is no longer black.** Parts of the land in the distance (hills around
  Balmora, for example) were drawn pure black, with lit trees and rocks standing on them. The far
  terrain now draws its real ground textures.
- **The far shore is there when you arrive.** The game no longer lowers the view distance while
  the area is still loading, so the islands and trees across the bay show up from the start.
- **Ash storms and blight now arrive.** Before, a change to ash storm or blight weather never
  finished: the sky stayed on the old weather (often rain) instead. Ash storms and the blight
  now roll in as they should.
- **Softer shores.** Water now meets the land with a soft, shallow edge instead of a hard blue
  line, and the bright dotted fringe along some waterlines is gone.
- **Correct water reflections.** With reflection detail turned up, the water now mirrors the
  docks, ships and land above it, not the seabed under it.
- **Sun glare.** Looking towards the sun now gives Morrowind's sun flash and glare, and trees
  and buildings in front of the sun block it.
- **Fog.** Fog, ash storms, blight and blizzards let you see further than before (fog at
  Seyda Neen goes from about 32 m to about 48 m). Cloudy and overcast skies now reach your full
  view distance, and rain, thunderstorms and snow let you see further too. Clear weather is
  unchanged.
- **Shadows.** Buildings, fences and other objects now cast shadows, except on the low-memory
  quality the game picks for smaller machines.

## Plants and models

- **Lighter plants.** Leaves on 27 kinds of plants and trees, plus tapestries, Ashlander tents,
  Bitter Coast shacks and the Imperial ship (40 models in all), are drawn with crisp cut-out
  edges, and the game can draw them in far fewer batches.
- **Fewer cracks and flicker.** 70 models had hairline gaps you could see through, or two
  copies of one face fighting each other (many Imperial interiors, chests, benches, windows,
  the prison ship's floor). They are fixed.
- **No doubled triangles.** 209 models (Mehrunes Dagon's statue, Nordic greaves, Sheogorath's
  statue and others) drew some of their faces twice, which made see-through parts look too
  dark or too bright. Each face is now drawn once.

## Followers and escorts

- **Escorts walk instead of jumping.** A guide or companion ahead of you is no longer yanked back
  onto your spot when you take a short step or catch up; it keeps walking where it was going.
- **Followers step aside.** A follower brought along through a door or on travel now stands a
  body's width behind you instead of exactly on top of you, so an escort is no longer stuck
  against the person it is escorting.
- **Friends standing on your spot.** When a friend's character ends up standing where you are
  (after a party follow, for example), it waits beside you instead of jittering back and forth
  every two seconds.

## Chat, party and on-screen help

- **Party frame and compass belong to the game.** They now hide while a game window is open
  (inventory, map, journal, dialogue and the rest) and come back when it closes, like
  Morrowind's own HUD.
- **Nameplates stack.** When several players stand together, their nameplates stack neatly
  instead of piling into one unreadable spot. The compass does the same for party members in the
  same direction, and shows when a member has gone offline.
- **Notices stay readable.** Notices sit on a backing and leave after 10 seconds, and on-screen
  notes ("Mouse released" and others) sit below the compass instead of over it.
- **Less on screen.** The "Enter chat · O social" reminder above the health bar and the Controls
  button in Social are gone. Enter still opens chat and O still opens Social, and the keys are on
  our FAQ.
- **Chat has a close button.** An x in the chat's input row closes it and hands the keys back to
  the game.
- **The keys are on our FAQ.** opentes3.com lists the multiplayer keys (chat, channels, Social,
  trading, resting and more), checked against the game.

## Other fixes

- **Duels work.** In an accepted duel, melee blows now land even though player-versus-player is
  off everywhere else. They were silently dropped before.
- **Respawning in town.** If your party falls inside a town building, you come back outside the
  town's door, not next to whatever defeated you.
- **Soul gems and worn items.** A filled soul gem keeps its soul when you pick it up from the
  world, drop it, put it in a chest, trade it or log out, including the filled gems the game
  places on shelves and shrines. Wear and enchantment charge are kept the same way, and a trade
  no longer repairs a worn item.
- **Character names.** A name the server adjusts at creation is used everywhere from then on,
  and typing your name the way it was echoed back is no longer refused.
- **Single player saves.** Quitting single player now waits until your save is stored.
- **Smoother view distance.** On computers that cannot hold full view distance, the game stops
  retrying every 30 seconds and settles, and it lowers the view distance only when frames are
  clearly too slow.
