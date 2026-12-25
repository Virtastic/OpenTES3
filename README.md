# OpenTES3

**Morrowind in your browser: alone, or together in one shared world.** The OpenMW engine compiled to
WebAssembly, drawn with WebGPU, with a server that runs the world for everybody in it. By
[Virtastic](https://virtastic.app).

<p align="center">
  <a href="https://play.opentes3.com"><img src="docs/img/readme/hero-seyda-neen.jpg" alt="A swampy coast at noon under a cloudy sky: tall trees hung with moss, a river, thatched stone and timber houses on the far bank, and a mudcrab on the near shore" width="900"></a>
  <br><sub>Seyda Neen, the village where the game begins. OpenTES3 on WebGPU, low settings, December 2026.</sub>
</p>

<p>
  <a href="https://play.opentes3.com"><b>Play at play.opentes3.com</b></a> ·
  <a href="docs/RELEASE-NOTES-2026-12-25.md"><b>What is new (25 December 2026)</b></a> ·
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

**Contents:** [At a glance](#at-a-glance) · [Playing](#playing) · [The shared world](#the-shared-world) ·
[WebGPU](#webgpu) · [Graphics](#graphics) · [Compared with OpenMW and TES3MP](#how-it-differs-from-openmw-and-tes3mp) ·
[Known problems](#known-problems) · [How it is tested](#how-it-is-tested) · [For developers](#for-developers) ·
[License](#license-and-use) · [Credits](#credits)

## At a glance

| | |
|---|---|
| **Runs in the browser** | 64-bit WebAssembly with real threads. No plugin and no video stream: the game runs on your own computer. The engine is a 15 MB download. |
| **Two games** | Single player, entirely in your browser, and one shared online world. |
| **Your own story, in company** | Every character has their own journal and their own state of the quests. Friends in a party share quest steps. |
| **A server that runs the world** | A full copy of the engine on the server moves the townspeople and creatures, fights their battles and decides the loot. |
| **WebGPU** | The default renderer, with WebGL2 as the fallback. |
| **Up to 128 players** | Measured with bots on the server we ship, at full simulation speed. |

<table>
<tr>
<td width="50%"><img src="docs/img/readme/ship-at-the-dock.jpg" alt="A wooden pier with rope railings leads to a sailing ship with one mast, a figure standing on deck, calm blue sea and a clear sky"><br><sub>The ship that brings you to Morrowind</sub></td>
<td width="50%"><img src="docs/img/readme/seyda-neen-street.jpg" alt="A dirt street between stone and plaster houses with thatched roofs, two villagers and two guards in armour on it, blue sky above"><br><sub>Morning in Seyda Neen</sub></td>
</tr>
</table>

> **openmw-web is now OpenTES3.** This repository was renamed on 2026-12-01 for the 2.0 release. Old links,
> clones and forks of `Virtastic/openmw-web` lead here. `main` is OpenTES3 (v2). The original openmw-web (v1) is
> frozen on the `v1` branch and the `v1-final` tag, and morrowind.virtastic.app now sends you to play.opentes3.com.

## Playing

You need a desktop or laptop computer with **Chrome or Edge 133 or newer, or Firefox 134 or newer**. Safari, phones
and tablets are not supported.

### Single player

Open [play.opentes3.com](https://play.opentes3.com) and pick **Morrowind**. It runs entirely in your browser and
keeps working when the online world is down.

- **The free demo world:** no account and no game files needed.
- **Your own `Data Files` folder:** read on your computer, never uploaded, no account needed. In Firefox the folder
  goes through a file selection ([playing in Firefox](docs/FIREFOX.md)).
- **The server's copy:** only for signed-in accounts that were invited or have proven that they own the game.

Saves and mods stay in your browser. You can download your saves and import them on another computer. A single-player
character never appears online.

### Online

Pick **Morrowind Online** and sign in with Google or Discord. **The online world is in a closed test: a new account
needs an invitation.** With an invitation you play from the server's copy of the game, with nothing to install or
upload. You must be 13 or older and own Morrowind.

Your character and progress are kept on the server, your settings and key bindings in the browser. The game picks low,
medium or high quality by itself. On weaker machines, lower **Resolution** in Options, Video.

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

## The shared world

There is one online world and everybody is in it.

- **The server runs the world.** A full copy of the engine, without a picture, runs on the server. It moves the
  townspeople and creatures, fights their side of a battle, and decides loot, containers and locks. Your browser draws
  what it says and sends what you do; the server checks what it receives.
- **Your story is your own.** What your quests change belongs to your character: your journal, your reputation, your
  bounty, who is dead, where people have gone, which doors are open. Somebody else in the same room sees the state
  their own story has reached.
- **Play the quests with friends.** Up to six people form a party and play in the leader's story. When a friend beside
  you finishes a step, your quest moves too, if you are on the same quest and at the same point. If you are further
  behind, you catch up first: let whoever is less far along lead.
- **You are not alone.** You see everybody else in the world, and you can talk, whisper, trade, send letters and become
  friends. The world is built so that a stranger cannot finish, spoil or take your quest. What you lay on the ground,
  others can pick up.

A few things differ from the original on purpose, because it was made for one player:
[`docs/KNOWN-LIMITS-V2.md`](docs/KNOWN-LIMITS-V2.md).

## WebGPU

WebGPU is the default in every supported browser that offers it. If the browser or the graphics card cannot do it, or
it fails while you play, the page reloads on WebGL2 and you go on in the same game.

- **OpenMW's shaders stay the source.** When we build the engine, every variant the game uses is translated from GLSL
  to WGSL and validated: **1,428 shader modules**. Nothing is translated on your computer.
- **756 recorded pipelines** ship with the engine, so a first visit can prepare them instead of meeting them one by one.
- **OpenSceneGraph still organises the scene.** Our bridge, about 27,700 lines of C++, turns its draws into WebGPU
  draws. An object that did not change is drawn again from its record.
- **One engine file carries both renderers.** Which one runs is decided when the page starts.

**Is it faster than WebGL2? Not yet.** In our December tests on one Intel Arc A750, a WebGPU frame took about 6 to 16
percent longer than a WebGL2 frame, down from about 50 percent at the end of November. The time goes into the
processor's work for each draw, not into the graphics card. We have not measured other cards.

| Browser | The game | WebGPU |
|---|---|---|
| Chrome, Edge | 133 or newer | Windows and macOS; on Linux it depends on the card and driver |
| Firefox | 134 or newer | Windows from 141, Apple chips from 145 or 147 depending on macOS; WebGL2 elsewhere |
| Safari, phones, tablets | not supported | - |

Firefox works; expect a few more short hitches than in Chrome.

## Graphics

<table>
<tr>
<td width="50%"><img src="docs/img/readme/ascadian-isles-clear.jpg" alt="Green hills with giant mushrooms and leafy trees under a blue sky, a small fenced field, a two-legged guar on the path, red berry bushes in front"><br><sub>The Ascadian Isles on a clear day</sub></td>
<td width="50%"><img src="docs/img/readme/ascadian-isles-thunderstorm.jpg" alt="The same field, mushrooms and guar under a dark grey sky in heavy rain"><br><sub>The same place in a thunderstorm</sub></td>
</tr>
</table>

The look is built on **Morrowind's own textures**: nothing upscaled, nothing redrawn. The work goes into light, water,
air and distance. On medium and high the game adds:

- shadows by day, and by night shadows that fall away from the moon;
- haze over distant land, instead of a wall of fog;
- water that takes its colour from the place and its depth, and a rough sea in ash storms;
- on separate graphics cards, metal that catches the lamplight and ground that gets wet in the rain.

On low settings leaves and reeds move in the wind, and the view stays shorter to keep the frame rate up. OpenMW has
shadows, distant land and shader water too; here they are on by default and tuned for the browser.

Two community packs, Morrowind Optimization Patch and Project Atlas, make many models cheaper to draw.

<table>
<tr>
<td width="33%"><img src="docs/img/readme/shop-by-candlelight.jpg" alt="A dim wooden shop lit by candles: a high elf trader behind a counter, shelves of pots on the left, a tapestry behind him"><br><sub>A shop by candlelight</sub></td>
<td width="33%"><img src="docs/img/readme/character-with-torch.jpg" alt="Seen from behind, a character in a horned helmet and a black and gold tunic holds a burning torch at a riverbank; a stone house and hazy trees beyond"><br><sub>A character with a torch by the river</sub></td>
<td width="33%"><img src="docs/img/readme/skaal-village-snow.jpg" alt="A large dark timber hall with a steep roof and carved posts in the snow, snowy firs behind it, a blue painted house on the right"><br><sub>The Skaal village on Solstheim</sub></td>
</tr>
</table>

<sub>All pictures are uncorrected captures from our own test runs in December 2026, on WebGPU, most of them on low
settings. They were taken shortly before the release of 25 December; its daylight colours are a little stronger.</sub>

## How it differs from OpenMW and TES3MP

OpenTES3 stands on [OpenMW](https://openmw.org/). The engine, years of work by the OpenMW team, is what makes Morrowind
run at all. We carried it into the browser, wrote a WebGPU renderer for it and built one shared world on top.
[TES3MP](https://github.com/TES3MP/TES3MP) brought multiplayer to OpenMW years before us.

| | OpenMW | TES3MP | OpenTES3 |
|---|---|---|---|
| **What it is** | open-source engine for Morrowind, with its own editor | multiplayer for OpenMW | OpenMW in the browser: single player and one shared world |
| **Runs on** | Windows, macOS, Linux | Windows, Linux | desktop Chrome, Edge and Firefox, nothing to install |
| **Players** | one | several on one server | alone, or up to 128 in one world |
| **Servers** | none needed | anybody can host their own | one world, hosted by us |
| **Who moves the townspeople** | your computer | one of the players' computers | a copy of the engine on the server |
| **Quests** | your own | shared across the server by default, can be switched off | each character has their own; a party shares steps |
| **Drawing** | OpenGL | OpenGL | WebGPU, with WebGL2 as the fallback |
| **Shaders** | GLSL, compiled on your machine | GLSL, compiled on your machine | the same GLSL plus ours, translated to WGSL when we build |
| **Program** | native | native | 64-bit WebAssembly, 8 worker threads |
| **Game files** | read from your disk | read from your disk | streamed as you need them, or read from your folder |
| **Mods** | wide support | yes, set by the server | your own in single player; online only the server's list |
| **License** | GPLv3 | GPLv3 with additional terms | GPLv3 or later; our server AGPLv3 or later |

**Which one is for you?** For the best desktop single player with many mods, use OpenMW. For your own server with your
own rules, look at TES3MP. For Morrowind in a browser tab, alone or with everybody else in one world, you are in the
right place.

<sub>Compared on 25 December 2026 with OpenMW 0.52.0 and TES3MP 0.8.1, from their own pages.</sub>

### What we changed, in numbers

- **6,322 commits** since work on the shared world began on 27 October 2026.
- About **116,000 lines added** to OpenMW's own tree (engine, scripts and data), and 1,600 removed. The WebGPU
  renderer, the server and the web pages come on top.
- **More than 1,400 faults** found, written down one by one and mended in the code
  ([the log](docs/sp-with-friends/INDEX.md)). Most came from the same question: what does Morrowind do when there is more
  than one player?

## Known problems

- **Long journeys get slower.** In our test on low settings the picture fell from about 65 to 47 frames a second in
  Seyda Neen after some 25 minutes of travelling. We are working on it.
- **Tribunal, the Imperfect in the Clockwork City:** wait until he has woken up and comes at you before you strike. If he
  dies before that, the door behind him can stay shut for you and your party.
- **Raven Rock, "Drastic Measures" on Carnius's side:** a friend who joins late and leaves before the end can find the
  camp empty. Play it with the same party from start to finish.
- **If your connection breaks at a bad moment,** a thing or a few coins can, rarely, still be lost.
- **Some very new phone chips** cannot start WebGPU yet and fall back to WebGL2. Phones are not supported.

The full list is in the [release notes](docs/RELEASE-NOTES-2026-12-25.md). Found something else? Tell us on
[Discord](https://discord.gg/PzFfDkbSue) or open an [issue](https://github.com/Virtastic/OpenTES3/issues).

## How it is tested

This release went through 10,743 passing server tests and 7,175 checks of the game's own scripts. Then real browsers,
steered by scripts, played 40 journeys against a real server, and all 40 passed. Two such players in a party also ran 134 of the
772 quest plans we made from the three games; 132 went through, some with a step set by the test itself. **The other plans
have not been played on this build**, so there will be quests with faults we have not met.

The evidence, with everything that was not green, is in [`docs/GATE-EVIDENCE-V2.md`](docs/GATE-EVIDENCE-V2.md).

## For developers

This is a code-only repository: game files, dependency caches and build outputs are not in it.

| Path | Purpose |
|------|---------|
| `openmw/` | the engine: OpenMW with our changes; the multiplayer scripts are in `openmw/files/data/scripts/mp/` |
| `server/` | the server (TypeScript, Node 22): the world, sign-in, saves, dashboard, and its tests |
| `play/` | the web pages: front page, game page, mods, saves |
| `wasm-build/` | building the engine for the browser, the WebGPU renderer (`webgpu/`), the browser tests (`mp-harness.mjs`, `mp-scenarios/`) |
| `deploy/`, `ci/` | containers, proxy and deploy scripts; test runners |
| `docs/` | decisions, known limits, evidence, release notes, the log of findings |
| `fsroot/` | what is packed into the engine's data; no Bethesda files |

- **Server tests:** `cd server && npm ci && npm test` (Node 22; the whole suite takes a while). One file:
  `npx tsx --test test/<name>.test.ts`.
- **Script tests:** `bash wasm-build/lua-tests/run.sh` (needs Docker).
- **Browser tests:** `ci/jenkins/run-harness.sh`; it needs both images built and your own game files. See
  [`CLAUDE.md`](CLAUDE.md).
- **Building the engine:** Emscripten 6.0.1, the dependencies and the known traps are in
  [`docs/BUILDING.md`](docs/BUILDING.md). [`docs/WEBGPU.md`](docs/WEBGPU.md) describes the renderer, and
  [`WASM_ADAPTATIONS.md`](WASM_ADAPTATIONS.md) how the desktop engine first came into a browser tab; both have older
  parts from before WebGPU became the default.
- **Upstream:** `openmw/` started from the OpenMW commit in [`.openmw-base-commit.txt`](.openmw-base-commit.txt).
- **Hosting:** OpenTES3 is one world, run by us, and there is no installer for a server of your own. How we build and
  deploy it is in [`AGENTS.md`](AGENTS.md); [`docker-compose.yml`](docker-compose.yml) is a local example for images you
  built yourself.

Pull requests are welcome: [`CONTRIBUTING.md`](CONTRIBUTING.md).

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

- **OpenMW,** the engine this is built on, by the [OpenMW team](https://openmw.org/).
- **TES3MP,** by [its team](https://github.com/TES3MP/TES3MP), which showed the way for multiplayer in Morrowind.
- **Morrowind Optimization Patch** by Greatness7, Melchior Dahrk, Remiros and many others, and **Project Atlas** by
  Melchior Dahrk and the Project Atlas team; the full list of names is in
  [`THIRD-PARTY-LICENSES.md`](THIRD-PARTY-LICENSES.md).
- **The demo world:** the OpenMW Example Suite (CC-BY / CC-BY-SA) by DestinedToDie and contributors, plus the OpenMW
  template data files.
- **Browser port, WebGPU renderer, shared world, tooling and hosting:** © 2025–2026
  [Virtastic](https://virtastic.app). See [`NOTICE`](NOTICE) and [`AUTHORS.md`](AUTHORS.md).
