# OpenTES3

**One seamless public Morrowind world, in your browser.** The OpenMW engine, compiled to
WebAssembly, with a server that owns the world. By [Virtastic](https://virtastic.app).

<p align="center">
  <a href="https://play.opentes3.com"><img src="docs/hero-seyda-neen.jpg" alt="Morrowind running in a desktop Chrome tab: the opening town of Seyda Neen, with the Census office, a silt strider, and the player on the dock" width="850"></a>
</p>

<p>
  <a href="https://play.opentes3.com"><b>▶ Play at play.opentes3.com</b></a> ·
  <a href="https://discord.gg/PzFfDkbSue">Discord</a> ·
  <a href="https://www.youtube.com/@Virtastic-Apps">YouTube</a> ·
  <a href="https://github.com/Virtastic/OpenTES3/issues">Issues</a> ·
  <a href="https://github.com/Virtastic/OpenTES3/discussions">Discussions</a>
</p>

[![Discord](https://img.shields.io/badge/Discord-join%20the%20server-5865F2?logo=discord&logoColor=white)](https://discord.gg/PzFfDkbSue)
[![Support on Patreon](https://img.shields.io/badge/Patreon-support-F96854?logo=patreon&logoColor=white)](https://www.patreon.com/virtastic)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-buy%20us%20a%20coffee-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/virtastic)
[![YouTube](https://img.shields.io/badge/YouTube-Virtastic-FF0000?logo=youtube&logoColor=white)](https://www.youtube.com/@Virtastic-Apps)
[![Reddit](https://img.shields.io/badge/Reddit-r%2Fvirtastic-FF4500?logo=reddit&logoColor=white)](https://www.reddit.com/r/virtastic)
![License: GPL-3.0-or-later, server AGPL-3.0-or-later](https://img.shields.io/badge/license-GPLv3%20%2B%20AGPLv3-blue)
![Platform: Chrome, Edge, or Firefox desktop](https://img.shields.io/badge/browser-Chrome%20%2F%20Edge%20%2F%20Firefox-brightgreen)

> **openmw-web is now OpenTES3.** This repository was renamed from `openmw-web` on 2026-12-01
> for the 2.0 release: a massive overhaul from a browser port into one shared Morrowind world.
> Old links, clones and forks of `Virtastic/openmw-web` redirect here. `main` is OpenTES3 (v2);
> the original openmw-web (v1) is kept on the `v1` branch and the `v1-final` tag.

OpenTES3 (formerly openmw-web) is a WebAssembly build of
[OpenMW](https://openmw.org/), the open-source reimplementation of *The Elder Scrolls III:
Morrowind*, joined to one shared world that everyone plays in. The engine runs client-side in a
desktop browser - no plugins, no streaming service, and no game data included: you prove you
own Morrowind once and the server does the rest.

v1 (the single-player and self-hosted openmw-web that ran at morrowind.virtastic.app, which now
redirects to play.opentes3.com) is frozen on the `v1` branch and the `v1-final` tag.

## Running the world (v2)

v2 is one hosted public world, play.opentes3.com, deployed by us; there is no self-host
installer, setup wizard or published server image (CL12). Production is two containers on one
host, each its own compose project in its own directory: `opentes3` (the engine image: the front
page, the game and its Caddy, [`deploy/Caddyfile`](deploy/Caddyfile)) and `opentes3-mp` (the
gateway, the one world and the sim peer, from `server/Dockerfile.simpeer`), behind an edge Caddy
and a CDN.

1. **Build** both images locally: `MWDATA_DIR=<Data Files> deploy/build-prod.sh` (`--dry-run`
   first). It builds the engine without test hooks and the peer with the phase tables, and
   refuses images that fail `deploy/lib/verify-images.sh`.
2. **Ship** with [`deploy/deploy-compose.sh`](deploy/deploy-compose.sh) (`--dry-run` first): it
   tags the running images `:prev`, backs up the data directory, loads the new images over ssh,
   starts both projects and runs the gates, rolling the images back on a failure. Rollback is
   images only; restoring data is manual ([`docs/OPS-RECOVERY.md`](docs/OPS-RECOVERY.md)).
3. **Edge**: CDN, origin certificate, trusted proxies and OAuth redirect URIs are in
   [`deploy/edge/README.md`](deploy/edge/README.md); the config template is
   [`deploy/config.playtest.example.toml`](deploy/config.playtest.example.toml).

The full procedure, and the rule that every deploy needs the maintainer's go-ahead, is in
[`AGENTS.md`](AGENTS.md) ("Where things run"). The root
[`docker-compose.yml`](docker-compose.yml) is only a local example of the same two-container
layout, for running locally built images on `localhost`. Stuck? Ask in
[Discord](https://discord.gg/PzFfDkbSue).

### One deployment, both games (OT3-293)

Every deployment serves single player as well as the online world. The front page `/` is a
chooser: **Morrowind** (single player, runs entirely in the browser) and **Morrowind Online**
(the sign-in page at `/play`, then `/join`). The engine container serves `/`, the game page
and the engine files itself and proxies only the gateway's paths, so **single player keeps
working while the gateway restarts or is in a maintenance window**; only the Online card says
the world is unavailable. `[setup] singlePlayer = false` offers Online only.

Single player has three data routes, picked on the chooser's Morrowind step:

1. **the free demo** (`index.html?nomw`): the OpenMW example content baked into the engine
   data, no account, no retail files;
2. **your own `Data Files` folder** (`?src=local`): read by the browser from your disk, never
   uploaded;
3. **the hosted copy**: the server's `/mwdata`, only for a signed-in account whose `.esm`
   files passed the ownership check (during the invite-only closed test, also for invited
   testers: `[content] serveToInvited`). Retail data is never served to an anonymous or
   uninvited, unverified visitor (see [`docs/LEGAL.md`](docs/LEGAL.md); `server/test/singleplayer.test.ts`
   pins it, and the deploy gate `ci/jenkins/sp-gate.sh` checks it on every deploy).

Without the engine container in front (the gateway or world server publishing its own port
with the player app mounted at `/client`), the Node server serves the same front page; a
gateway with no player app keeps the sign-in page at `/`.

## Playing

Open [play.opentes3.com](https://play.opentes3.com) in desktop Chrome, Edge or Firefox, pick **Morrowind Online**
and sign in with Google or Discord - those are the only sign-ins, and accounts are keyed on the provider's stable ID,
never your email. The first time, upload `Morrowind.esm`, `Tribunal.esm` and `Bloodmoon.esm` as proof
that you own the game (Game of the Year edition); after that the server streams the game data to your browser, on any machine. Create a
character and you are in the world with everyone else.

Settings and keybindings persist in the browser; your character and progress live on the
server. In-game, **Options → Video** has a resolution-scale setting - drop it a notch on
lighter hardware.

### Troubleshooting

- **The ownership check refuses my file.** Upload the three `.esm` files from your own
  install's `Data Files` folder (Steam, GOG or disc); mods and edited masters are refused.
- **Stuck on loading.** Check the browser requirement below; Safari and mobile do
  not work.

More help: [Discord](https://discord.gg/PzFfDkbSue).

## Two games, one deployment

The front page offers **Morrowind** (single player: it runs entirely in your browser, with its
own saves and mods, and keeps working when the server is down) and **Morrowind Online** (the
shared world). Single player can use the free demo world with no account, your own Data Files
folder (read in the browser, nothing uploaded), or, once you have passed the ownership check, the
server's copy.

### Mods in single player

Open **Mods** on the Morrowind step of the front page. **Add a folder** or **Add a .zip**
(7z and rar are not supported: unpack them first); the mod is copied into this browser's
private storage, never uploaded. Switch mods and individual plugins on or off, drag them (or
use Up/Down) to set the load order, and fix what the page flags: a plugin whose master is
missing is left out and named, a wrong order can be fixed in one click, and files that two
mods both provide are listed with the winner. Profiles keep several mod lists (Vanilla always
loads none of your mods); each save remembers the profile that made it. Remove a mod to free
its space. Your mods and single-player saves never affect Morrowind Online, which always
loads the server's own mod list.

If a mod stops the game from starting, the next visit offers **safe mode** (or open
`/?play=sp&safe=1`): it starts without your mods, so you can switch the bad one off. Removing
a mod or deleting a save is refused while that game is open in another tab; close it first.

## The world

There is one online world and everyone is in it: no instances, no private servers, no world to
create. You can group up with friends, whisper, mute, block and report in-game. What your
character has done (a quest NPC you killed, a door your quest locked) is yours. Other players
see their own version of those things ([`server/docs/WORLD-MODEL.md`](server/docs/WORLD-MODEL.md)).

The server owns the world: NPCs, combat resolution and loot are simulated server-side by a
headless copy of the engine, so a modified client cannot author what an NPC did.

## What's in this repo

A code-only repo - game assets, dependency caches and build outputs are gitignored.

| Path | Purpose |
|------|---------|
| `openmw/` | OpenMW engine source (upstream plus local WASM changes) |
| `play/` | Browser front-end: the chooser and `/join` (launcher.html), game page, dev server |
| `server/` | The server (TypeScript/Node): the world, SSO, the ownership check, admin |
| `wasm-build/` | Build scripts, patches and tooling for the WASM engine |
| `deploy/` | Container and reverse-proxy config |

The `openmw/` tree tracks upstream at the commit recorded in
[`.openmw-base-commit.txt`](.openmw-base-commit.txt); how the desktop engine was made to run
in a browser tab is written up in [`WASM_ADAPTATIONS.md`](WASM_ADAPTATIONS.md).

## Testing

- Server: `cd server && npm test` (TypeScript check plus the unit suite).
- Lua: `bash wasm-build/lua-tests/run.sh` (needs Docker).
- End to end: the multiplayer browser harness (`ci/jenkins/run-harness.sh`, with
  `server/bots/`). It runs locally in Docker; Jenkins is retired. See [`CLAUDE.md`](CLAUDE.md).

See [`CHANGELOG.md`](CHANGELOG.md) for what changed.

## Building from source

Only needed if you are changing the engine itself. The
toolchain (Emscripten 6.0.1), the dependency stack, the wasm64 story and every hard-won
gotcha live in [`docs/BUILDING.md`](docs/BUILDING.md). Questions:
[Discord](https://discord.gg/PzFfDkbSue).

### Browser requirement

Desktop Chrome or Chromium with MEMORY64 (Chrome/Edge 133+): the engine needs
SharedArrayBuffer + threads, WebGL2 via ANGLE, `EXT_clip_control`, and the File System
Access API (Firefox 134+ also runs it, without the folder picker: own-data folders go through a file input; [playing in Firefox](docs/FIREFOX.md)). Safari and mobile are not supported.

## License and use

OpenTES3 is free software. The engine and most of this repository are under the
[GNU GPL v3 or later](LICENSE), because they are built on OpenMW, which is GPLv3. Our own
multiplayer server in `server/` is under the [GNU AGPL v3 or later](server/LICENSE), apart
from a few files ported from OpenMW that stay GPL. [`NOTICE`](NOTICE) has the exact map,
the additional terms and the trademark policy; bundled dependencies keep their own licenses
(see [`THIRD-PARTY-LICENSES.md`](THIRD-PARTY-LICENSES.md)). In short:

- **You may** use, study, modify and share OpenTES3, and run your own copy, under the
  GPLv3 and the AGPLv3.
- **You must:**
  - keep the copyright notices, the `NOTICE` file and the "OpenTES3 by Virtastic" credit,
    in the source and in the app's credits;
  - mark your changes, and ship the source of what you distribute under the same licenses;
  - if you run a modified server for other people over a network, offer those players the
    complete source of your modified server, your changes included (AGPL);
  - give your fork or service its own name.
- **You may not:**
  - call a fork, a modified version or a hosted copy "OpenTES3", or use the OpenTES3 or
    Virtastic names or logo for it, or suggest that we made or endorse it;
  - present the project, or our authors' work, as your own;
  - host, stream, share or sell Bethesda's game data with this software without
    Bethesda's permission: these licenses give no rights to it.

The GPL lets anyone sell copies, or charge for hosting their own modified version, as long
as they follow these terms; because OpenMW is GPL, that cannot be forbidden, and these
terms do not try to.

### Game data and trademarks

*The Elder Scrolls*, *Morrowind*, *Tribunal* and *Bloodmoon* are trademarks of ZeniMax
Media / Bethesda Softworks, and the games' data files are their property. They are not
covered by this project's licenses and are not ours to license. This project is not
affiliated with, endorsed by, or associated with Bethesda or ZeniMax. No Morrowind game
data is included or distributed in this repository. During the current invite-only closed
test, play.opentes3.com streams a hosted copy of the data to invited testers; the open
service streams it only to players who prove they own the game by uploading their own
`.esm` files. Nobody else may host, stream or redistribute Bethesda's data through this
software without Bethesda's permission.
The engine is OpenMW, an independent reimplementation that ships no Bethesda assets.
"OpenTES3" and "Virtastic" are Virtastic's names; see the trademark policy in
[`NOTICE`](NOTICE).

## Community

- **[Discord](https://discord.gg/PzFfDkbSue)** - the fastest place for help, screenshots,
  and news. Technical deep-dives welcome.
- **[YouTube (@Virtastic-Apps)](https://www.youtube.com/@Virtastic-Apps)** - demos, build
  logs, and other native-to-browser ports.
- **[Reddit (r/virtastic)](https://www.reddit.com/r/virtastic)** - releases and discussion.
- **[LinkedIn](https://www.linkedin.com/company/virtastic)** - company news.
- **[GitHub Discussions](https://github.com/Virtastic/OpenTES3/discussions)** - longer
  questions and showcases.

Bugs and features go to [Issues](https://github.com/Virtastic/OpenTES3/issues); pull
requests are welcome, see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Support the project

OpenTES3 is built and hosted by [Virtastic](https://virtastic.app). If you enjoy it, you
can support us on [Ko-fi](https://ko-fi.com/virtastic) or
[Patreon](https://patreon.com/virtastic) - it pays for the servers and the development time.
Nothing is behind a paywall: every mode is free to everyone, and no tier buys a feature.

## Credits

- WASM port, tooling, and hosting: © 2025–2026 [Virtastic](https://virtastic.app). See
  [`NOTICE`](NOTICE) and [`AUTHORS.md`](AUTHORS.md).
- OpenMW: the engine this is built on, by the [OpenMW team](https://openmw.org/).
- Demo world: the OpenMW Example Suite (CC-BY / CC-BY-SA) by DestinedToDie and contributors,
  plus the OpenMW template data files.
