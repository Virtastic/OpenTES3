# 579: friends and NPCs overran every stop and stepped back

- **Where:** `openmw/files/data/scripts/mp/interp.lua` `Interp:velocity`, used by the steering in `puppet.lua`.
- **What:** a friend runs up to you and stops. Their copy runs on past the spot, then walks backwards onto it. It
  happened at every stop, on a perfect connection too. NPC copies use the same steering.
- **Who:** everybody, all the time. **Severity:** medium: small, but it is why a copy looks less solid than an NPC.
- **Reproduce:** a friend runs past you and lets go of the key.
- **Root cause:** a copy is told to go as fast as its friend goes, plus what closes the gap. The speed was measured
  over the 100 ms before the drawn moment, so it was 50 ms old on average: for 100 ms after the stop the copy was
  still told to run.
- **Fix (OT3-2089):** the same 100 ms, half before and half after the drawn moment. The later half is already on this
  screen, because a copy is drawn about 100 ms behind the newest pose.
- **Traffic:** no change. **Cost:** one more look into the pose buffer per moving copy and frame, about 2 us with
  Lua 5.1 on the laptop under load; not measured in the browser.
- **Proof:** the real `puppet.lua` in finding 456's simulator, 2 s of running and 1 s of standing, 60 fps unless noted:

  | speed | before | after |
  |---|---|---|
  | 282 u/s | back at 40 of 40 stops, 7 u, 0.17 s | 1 of 40, 0.3 u |
  | 450 u/s | 40 of 40, 13 u, 0.23 s | 25 of 40, 0.8 u, 0.04 s |
  | 450 u/s at 30 fps | 40 of 40, 16 u, 0.26 s | 40 of 40, 2.7 u, 0.08 s |

  Lua runner "finding 579": four checks, all failed before. In the same simulator a 200 ms connection that loses 2% of
  its packets had the copy walk backwards in 3.7% of the frames of a steady run, and in none after. It is a
  model of the engine's movement; nobody has looked at it in a browser. Needs an engine rebake.
- **Left:** when a lost packet holds the stream up for 0.2 to 0.4 s, the copy waits and then catches up (standing in 6%
  of the frames at 200 ms and 2% loss). It is not teleported.
