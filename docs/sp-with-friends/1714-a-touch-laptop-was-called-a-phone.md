# 1714: a laptop with a touch screen was called a phone

- **Where:** `server/web/play.js` (the check before the sign-in).
- **What:** on a laptop with a touch screen, a browser window under about 1100 x 820 got "This game needs a keyboard and mouse:
  it has no touch controls yet. Open this page on a desktop or laptop." instead of the sign-ins. That is where the
  player was. A window made larger and a reload helped, which the text does not say.
- **How to reproduce:** a touch laptop, the window not maximised (1000 x 700, or half the screen), open `/play`.
- **Who:** players with a touch laptop, mostly Windows. In the live logs kept here (32 lines "door refused: phone") all but one name
  Android; one names desktop Linux, which may be such a laptop or a phone asking for the desktop page.
- **Severity:** medium (few, but not let in, with a wrong reason).
- **Root cause:** any touch point counted as "touch device". The game page itself asks better: no mouse or trackpad at all.
- **Fix (OT3-2862):** the sign-in page uses the game page's rule, and still only for small screens.
- **Not changed:** a tablet passes here, signs in and is refused by the game page, which names its way round (`?touchok`).
  Refusing it earlier would close that way: the maintainer's decision.
- **Proof:** `signindoor.test.ts` (failed before). Not seen on a real touch laptop: Chromium's emulation takes the mouse away.
- **Ships with:** the server image. The live build 8093645c has the fault.
