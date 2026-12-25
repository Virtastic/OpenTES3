# 1770: Players' display names went into the server's client log

- **Where:** `play/index.html`, the `state=` part that each page adds once per load to its telemetry line.
- **What:** the page sent every state key under 60 characters except a list of banned ones. The roster (`players`), the nameplates, the party's
  frame, the compass and the party map were not on that list, so with one or two people about their names went into the log. So did the last key pressed.
- **Who:** everybody online. The log is private and the server knows the names, but logs are copied out for study. **Severity:** low.
- **Fix (OT3-2911):** the other way round: the page sends only the keys named in `OMW_STATE_DUMP`, none of which holds a name or anything written.
- **Proof:** `statedump2911.test.ts` puts a name into 26 keys, one of them unknown, and finds none in the line; it also reads the scripts that set the keys.
  **Page only.** The live build has the fault: its log shows those keys.
