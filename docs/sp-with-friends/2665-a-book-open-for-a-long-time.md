# 2665: a book that lay open for more than ten minutes was taken without a word to the server

- **Where:** `openmw/files/data/scripts/mp/objects.lua` (`pollBookReads`, `setUiMode`).
- **What:** a click on a book in the world reads it; only the window's "Take" moves it. The page watches such a book for its Take, but it
  watched for 600 seconds of the clock and not for as long as the window was open. After that a Take was not reported.
- **Who is affected:** whoever is called away with a book or a scroll open and takes it afterwards. **Severity:** low, nothing is lost.
  Live has it.
- **Fix (OT3-3635):** the watch on a book does not grow old while its own window is open; ten minutes after it was closed it ends, as before,
  also when another book is open by then.
- **Left as it is:** a line that drops while the book is open. The new session forgets the watch, because it can be another character's. A Take after that is not
  reported: the book is in the pack, and it lies in the world again on the next visit.
- **Proof:** 4 checks in the Lua runner. Written, not run. Not played.
- **Needs:** an engine rebake (client Lua).
