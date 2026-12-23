# The Options menu in the browser

What every control in Options does here, whether it lasts, and how to undo it. Read in the code on 2026-12-23; **no control was
tried in a running game for this page**. A number is a finding in `docs/sp-with-friends/`.

## What is remembered, and where

- Each choice goes into the player's own settings in **this browser**, not into the account: another computer or browser starts
  fresh; another character, a new login, a reload and a new release keep it. Morrowind Online and single player have a store each.
- It is written when Options closes, every 15 seconds, and when the page is left. Only what the player changed is in it, and it
  wins over what the page picks for the machine (the tier) at every later start.
- The page takes back at a start: values WebGPU has no shaders for (OT3-1794), a viewing distance no tier has (2079), autosave
  online (2080), effects that are switched off (2083), lines the engine cannot read (1093).
- **To start over:** the error screen of a game that does not start or breaks has a link for it. Otherwise, with the game's tab
  open, add `?resetcfg=1` to its address (`&resetcfg=1` if there is a `?` already). It drops the settings, not the keys, characters,
  saves or the login, and works once (2115).

## The controls

"Live" = at once, no reload.

| Control | Works here | Can it do harm, and the way back |
|---|---|---|
| **Prefs** | | |
| Menu transparency, tooltip delay, subtitles, crosshair, best attack | live | no |
| Difficulty | single player; not shown online (the server's rule) | no |
| Actors processing range | live; online an own lower value is raised to the page's at the next start (OT3-278) | until then a player may rest beside an enemy |
| Autosave when resting | single player; online it does nothing (2080) | no |
| Mouse cursor for gamepads | only with a gamepad | no |
| **Audio** | | |
| Five volumes | live | silence: the sliders can still be seen |
| **Controls** | | |
| Invert, sensitivity, enable controller | live | no |
| Keys | live; kept also with Options open (2081); Ctrl+W, T and N belong to the browser | Reset Controls |
| **Video** | | |
| Resolution | live; a share of the full picture, menus stay sharp | blurred picture; pick Full |
| Window mode, window border, VSync | **nothing: shown grey** | no |
| Post processing | live | off: gamma, edge antialiasing and all effects do nothing, the picture gets darker |
| Field of view | live | no |
| Gamma | live, while post processing is on | black world, but the menu stays readable |
| Texture filtering, anisotropy | live | no |
| Viewing distance | live; online it is the most, and gives way when frames are slow; ends at three cells (2079) | slow on a weak machine; after a run the browser killed the machine's own value is back |
| Antialiasing | live, no more than 5.5 million pixels; on WebGPU four samples a pixel on top | slow; pick Off (2082) |
| Edge antialiasing | live | no |
| **Water** | | |
| Shader, refraction, texture size, reflection detail | live | slow with much reflection. With the shader off WebGPU has every shader it needs (looked up in the bake of 2026-12-23) |
| Sunlight scattering, wobbly shores, rain ripples | WebGL 2 live; WebGPU **grey** | no |
| **Lights** | | |
| Max lights | WebGL 2 live (1679); WebGPU **grey** | no |
| Per pixel lighting, particle lighting, clamp, classic falloff | WebGL 2 live; WebGPU **grey** | Reset |
| Clustered lighting | **nothing: grey** | no |
| Sunlight matches the sun, light distance, light radius, darkest interior | live | Reset, which gives the page's values |
| **Scripts** | OpenMW's own two pages (camera, controls) and those of a player's mods | see the mod |
| **Language** | after a reload; the text says "restart". Only OpenMW's own words, not the game's | pick English |

F2 opens OpenMW's window of screen effects. It saves the whole list, which then also hides effects a later release brings (2083).

## Not in Options

- **Size of texts and menus.** The browser's text size: Ctrl (on a Mac Cmd) with plus, minus and 0 while a window is open, or the
  zoom in the browser's own menu (2114). In play Ctrl with these keys belongs to the game.
- **Quality for the machine (tier).** The page picks it at each start; a player cannot choose it. For support, for one start:
  `tier=low`, `tier=mid` or `tier=high` in the address.
- **The renderer.** Online: Social > Settings > Renderer (Automatic, WebGL2, WebGPU). It says that the game reloads, and the
  choice is remembered in the browser, for both games. For one start: `renderer=webgl2`, `renderer=webgpu` or `renderer=auto` in
  the address.

## Decided

- What does nothing stays shown in grey, as in the original. Autosave online stays shown until after Christmas; it does nothing (2080).
- Ctrl with plus and minus is the browser's while a window is open: done (2114).
- Two lines for a player who wants to start over: done (2115).
