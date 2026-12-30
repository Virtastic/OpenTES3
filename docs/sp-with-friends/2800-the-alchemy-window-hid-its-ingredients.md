# 2800: on a laptop the alchemy window showed two thirds of one row of ingredients

- **Where:** `openmw/files/data/mygui/openmw_alchemy_window.layout`, its least size.
- **What:** the window opens at half the height of the picture, but at least 360 units. On a picture lower than 720 units that is
  what it gets. Its list is 48 units high there: one row of pictures of 42, and with the bar to scroll only 27 of them. The number
  of each ingredient stands at the foot of its picture, so the numbers were hidden. At 1366x768 the bar comes with the 16th kind.
- **How to reproduce:** 1366x768, a maximised browser, more than 15 kinds of ingredients, use a mortar.
- **Who:** every alchemist on 1280x720, 1366x768, 1536x864 and on 1920x1080 at 150 %, alone or online, until they drag the window
  larger (that is remembered). **Severity:** medium.
- **How found:** by calculating every window from the layouts. Not seen.
- **Fix (OT3-3735):** the least height is 424: two whole rows and the bar. The window was drawn as 444 high; from a picture of 848
  units on nothing changes. A player who had dragged it lower finds it at 424.
- **Proof:** `server/test/alchemyroom2800.test.ts`, written, not run. **Ships with:** the engine image.
