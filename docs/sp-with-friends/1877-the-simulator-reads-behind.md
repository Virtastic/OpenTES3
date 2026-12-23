# 1877: the server cut the simulator's connection when it was more than 1 MB behind in reading

- **Where:** `server/src/net/connection.ts` (`sendBinaryFrame`).
- **What:** a reader with more than 1 MB unread (`[limits] maxBufferedBytesHard`) is taken for one that has stopped, and the next pose
  sent to it ends the connection (`BACKLOG`). The rule held for the simulator too. When that starts into a full world, it gets
  the sheet, the pack and the facts of every player at once, and the poses of all players on top. Cut, it dials again and
  gets the same again.
- **Who:** the whole world, with many players, right after a restart of the simulator or on a machine under load. **Severity:** high
  if it happens. That a real start leaves more than 1 MB unread is not measured: the simulator reads on a thread of its own.
- **The native client has no limit that ends the connection here:** one message may have 64 MB; past 4 MB waiting it lets poses go
  and nothing else; the decoder has no limit on values (only 32 nested tables).
- **Fix (OT3-3043):** 256 MB for the simulator, and a warning `simpeer.reading_behind` above 1 MB. For players nothing changes.
- **One that has really stopped is still cut,** by the clock and not by the bytes: a process that no longer reads after 50 s without a
  pong; one whose game loop hangs while its reading thread goes on (it still answers the ping, and nothing piles up in the server)
  by the restart of a simulator whose cells have all fallen silent (`simpeer.restart_silent`), which this does not touch.
- **Proof:** `server/test/peerbehind1877.test.ts` (the unread bytes are a stand-in value in the first test; the second has a
  simulator that reads nothing, megabytes waiting for it and the clock put forward: cut by the ping). Server rebuild only. No scenario has run.
