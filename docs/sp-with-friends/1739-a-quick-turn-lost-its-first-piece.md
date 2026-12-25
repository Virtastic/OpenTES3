# 1739: a quick turn lost its first piece, and a fast mouse was cut off at 1000 counts an event

- **Where:** `play/index.html` (`mouseFilter`), `openmw/apps/openmw/mwinput/mousemanager.cpp`.
- **What:** two guards against false jumps of the captured mouse. The page held back the first event of 200 or more after a
  slow or resting hand, for good, although a second one after it proved that the hand was turning. The engine cut every
  event at 1000. Both numbers were chosen as screen pixels, but with raw input, which the page asks for since 1.7.15,
  they are the mouse's own counts: at 30 pictures a second a 3200 dpi mouse gives 1000 in one event at about
  24 cm a second.
- **What the player sees:** quick turns fall short, by a different amount each time; worse with a high-dpi mouse and at
  a low picture rate.
- **Who:** players with fast mice. **Severity:** medium.
- **How found:** by reading and counting; not measured with a real mouse.
- **Fix (OT3-2803, page and engine):** the page sends the held-back event after all when the next one, within a quarter of
  a second, goes the same way with at least an eighth of its speed. A jump that the hand does not follow stays out. The
  engine cuts at 1000 only where the browser gave no raw input. A page with an older engine, or the reverse, works.
- **Not covered:** a turn that fits into one single event is still taken for a jump.
- **Proof:** `server/test/play-mouse-filter.test.ts`; syntax gate on `mousemanager.cpp`.
