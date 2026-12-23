# Playing in Firefox

For players. What it says holds from the release of 2026-12-25 on.

Each line says how we know it: **[tried]** in a real Firefox 162, on Linux, with small test pages and our front page; **[live]** seen on
play.opentes3.com between 9 and 22 December 2026, before that release; **[read]** in the game's code or in Firefox's own documents, not tried by us.

The whole game has not been through our automatic test in Firefox yet. In Chrome it has.

## Does it work on my computer?

| Your computer | Works | Graphics |
|---|---|---|
| Windows | yes [live] | WebGPU, the new renderer, for most players (64 of 74 visits) [live]. Firefox has it from version 141 on [read]. |
| Mac with an Apple chip | yes [live] | WebGPU (19 of 19 visits by Mac) [live]. Firefox has it from version 145 on [read]. |
| Mac with an Intel chip | should [read] | WebGL2, the older renderer [read] |
| Linux | yes [live] | WebGL2, because Firefox has WebGPU switched off there (16 of 17 visits) [live] |
| Phone or tablet | not supported | |

- You need **Firefox 134 or newer** [read]. Most players had 161 or 162 [live], so older ones are little tried. If you can, update.
- The game chooses the renderer by itself. With WebGL2 you play the same game.
- You need a keyboard and a mouse.

## Good to know

- **Firefox asks whether the site may keep its data.** This comes on the front page when you start single player. Say yes: your saves then
  stay when the disk is nearly full. Without an answer the game starts after 20 seconds. [tried]
- **Esc frees the mouse first.** Press Esc again for the game's menu, or click the game to go on. [read]
- **Do not hold Shift when you right-click in the inventory, in a talk or in a menu.** Firefox then opens its own menu over the game, and no
  site can stop that. Close that menu and click the game again. While you walk and look around, this does not happen. [tried]
- **Your own Morrowind folder** has to be chosen again at every visit. Firefox cannot remember it for a site. It may speak of "uploading" the
  folder; for single player from your own files, nothing leaves your computer. [read]
- **WebGL switched off** (some privacy settings do that) is no obstacle where Firefox has WebGPU. [tried]
- **A private window works,** but when you close it, Firefox deletes the downloaded game files, your single-player saves and your settings.
  Characters in the shared world are kept on the server. [the downloads: tried; the rest: read]
- **A first visit downloads a lot,** and the game can stand still for a second or more while it does, more so on a slow disk [tried]. Later
  visits read the files from your disk.

## If something does not work

1. **"This browser is too old for the game".** Update Firefox, then open the page again.
2. **Clicking does not give the game the mouse.** Look for an open question or menu of Firefox, mostly near the address bar. Answer or close it,
   then click the game. [tried]
3. **There is no sound.** Click the game once. Firefox plays no sound before that. Then look at the speaker sign on the tab. [read]
4. **The picture is wrong, black or frozen.** Reload the page. If it comes back, update your graphics driver and Firefox.
5. **"Out of memory".** Close other tabs and programs and reload. [read]
6. **It still does not work.** Try Chrome or Edge on the same computer. Your characters in the shared world are there too. Single-player saves
   stay in the browser you played in: export them there and import them in the other one.

When you report a problem, tell us your Firefox version (menu, Help, About Firefox), your system and what you saw.
