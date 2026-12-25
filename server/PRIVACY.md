# openmw-mp — what the server stores

This document describes **everything** an `openmw-mp` server keeps about a player, where it
lives, how long it stays, and how to erase it. It is written for the operator: you are the
data controller for the server you run, and this is the inventory you need to answer a
player who asks "what do you have on me, and can you delete it?".

Nothing here is sent anywhere else. The server has no telemetry, no analytics, no outbound
network calls of any kind.

## Stored data

Everything lives under the data directory (`--data`, `/data` in the container).

| What | Where | Why |
|---|---|---|
| Account name (as registered, plus a lowercased key used as the filename) | `accounts/<name>.json` | identifies the account across sessions |
| Password hash — argon2id, OWASP 2024 baseline (m=19456 KiB, t=2, p=1) | `accounts/<name>.json` | authentication. The password itself is never stored and never logged |
| `createdAt` / `lastSeenAt` timestamps, rank (0-3), banned flag | `accounts/<name>.json` | moderation and operator visibility |
| Character document: appearance, equipment, inventory, stats, spells, position, journal, factions, bounty | `players/<name>.json` | the character has to exist between sessions |
| Ban entries: banned account name, or **IP address** for an IP ban, plus who banned, when, and the reason | `bans.json` | enforcing bans across reconnects |
| **SSO identity**: the provider's issuer URL and your opaque subject id at that provider (a Discord or Google user id), plus when it was linked | `identities/<sha256>.json` | recognising you on your next single sign-on. The server asks for `openid profile email` (Discord: `identify email`) and refuses a new account without a provider-verified address; that address is kept as the account's contact email only if it has none yet. When a new sign-in proves an address that a provider also verified for an existing account, you are told which provider that account was made with; nobody is signed in by address. Accounts are still keyed on `(issuer, subject)`, never the email, because email is mutable and providers re-assign it. Provider access/refresh/ID tokens are never stored: the code exchange happens server-side and the tokens are discarded once the identity is read |
| World state: cell deltas, containers, custom records, clock, weather | `world/` | shared world; keyed to cells and objects, **not** to people. The only per-player trace is a transient session `playerId` on objects a player spawned, which is a per-session number and not an identifier |
| Chat log: every chat line a player typed, with timestamp, account key, display name, session playerId and channel | `logs/chat-YYYY-MM-DD.jsonl` | moderation evidence. Public play needs an answer to "what was actually said". Off with `[moderation] chatLog = false` |
| Reports: who reported whom, the reason text, the reported player's cell at the time, and the last `[moderation] contextLines` chat lines (which quote **other** players) | `reports/<ts>-<reporter>.json` | acting on a `/report` requires the surrounding conversation; a reason alone is not actionable |
| Session/resume tokens | memory only | never written to disk; discarded on restart and when the window (`[login] resumeWindowSec`) expires |

**IP addresses**: the server holds a client's IP only for the lifetime of the connection
(per-IP connection and auth-attempt limits). It is written to durable storage in exactly one
case — an **IP ban** — and it is written to your **logs** (see below). Lifting the ban erases
the address.

## Single player (stored in the browser, not on the server)

Single-player Morrowind (the **Morrowind** card on the front page, OT3-293) keeps its saves,
settings, key bindings and mods **in the player's own browser** (IndexedDB databases
`/omwsp/demo` and `/omwsp/mw`, and the origin-private file system `omw-sp-mods/`). None of it
is sent to the server: there is no endpoint that accepts a single-player save or mod, and the
mod flow makes no network request with mod files (`server/test/spmods.test.ts`). The server
therefore holds nothing to erase for single player; a player clears it by removing their mods
on the Mods page, deleting saves from the Saves panel, or clearing the site's data in the
browser. A small amount of bookkeeping (the last choice on the chooser, which mod profile made
each save, whether the last boot reached its first frame) is kept in the browser's
`localStorage` for the same reason. Signing in for the hosted copy uses the account and
locker records above, unchanged.

## Logs

The server writes single-line JSON to **stdout** and never manages log files itself, so
retention is whatever your process supervisor does with that stream. Log lines include IP
addresses (connection open/refuse, auth, bans), account and display names, chat text,
admin actions, and — for `/console` — the full script that was sent to a client.

**Recommended: 14 days.** With systemd:

```
# /etc/systemd/journald.conf.d/openmw-mp.conf
[Journal]
MaxRetentionSec=14day
```

With Docker, cap the json-file driver (size-based, roughly a fortnight of a small server):

```yaml
logging:
  driver: json-file
  options: { max-size: "10m", max-file: "3" }
```

If you promise players a retention period, configure it — this file cannot enforce it for you.

### Chat logs and reports (the one log stream the server *does* manage)

**What players are told (OT3-278).** The chat panel's hint line (play/index.html) says:
"Chat, including whispers and party chat, is logged and kept for moderation (14 days by
default)." If you change `[moderation] chatLog` or `retentionDays`, change that line to match.

Unlike stdout, `logs/chat-*.jsonl` and `reports/*.json` are written and pruned by the server
itself. Retention is `[moderation] retentionDays` (**default 14**, matching the recommended
log and backup retention); pruning runs at boot and when the day rolls over, so a server that
is restarted regularly prunes regularly. Tell your players these exist — a chat log they did
not know about is the part operators get wrong.

**Bans and appeals (OT3-336).** A ban's disconnect message tells the player to appeal to the
operators and quotes `[moderation] appealContact` (an email, Discord invite or URL) when set: set it
before opening the server. **Minimum age:** the game is not directed at children under 13; state
the minimum age you enforce in your own terms (the server does not verify age).

Note the reports directory contains a **third party's** words: the context lines quote whoever
was talking at the time, not only the reporter and the target. Treat the directory as
restricted; `/reports` and `/chatlog` are rank 1 for the same reason.

## Erasure

To honour a deletion request, stop the server (or run against its data directory while the
account is offline) and:

```sh
node dist/server.mjs --data /data --delete-account "Player Name"
```

This removes:

- `accounts/<name>.json` (name, password hash if any, timestamps, rank);
- every `identities/<sha256>.json` linking that account to a login provider — an
  (issuer, subject) pair identifies a person *at that provider*, so it goes with the
  account. Removing it also stops the next SSO login from silently re-creating them;
- `players/<name>.json` (the whole character);
- any ban entry naming that account — a ban cannot outlive the data it names, so re-ban by
  IP first if you need the block to stick;
- **every chat line from that account** in `logs/chat-*.jsonl`. Day files are rewritten
  without those lines rather than deleted, so one player's erasure does not destroy
  everyone else's conversation (a file left with no lines at all is removed);
- **every report filed by or about that account** in `reports/`. This does delete reports
  *other* players filed about them — the alternative is keeping a dossier on someone who
  asked to be forgotten. Back the directory up first if you are erasing someone you may
  still need to ban.

The command prints what it removed, e.g.
`account=true character=true banEntry=false chatLines=37 reports=2`.

It deliberately does **not** rewrite world state (it contains no personal data) and cannot
rewrite your stdout logs — chat text appears there too, and that stream is yours to purge. After erasing, purge the name from rotated logs, e.g.
`journalctl --vacuum-time=1s` for a full wipe, or grep the name out of archived files.

### Players can do this themselves (OT3-395)

The character-select screen has **Download my data** (a JSON file: profile, every character
document, the uploaded-files record; no password hash or secrets) and **Delete my account**
(type DELETE; refused while a character is in play). Deletion runs the same eraser as the
command above, plus the locker and save bytes, and cannot be undone.

### The erasure window: backups (OT3-396)

Erasure removes live data at once. Backups are point-in-time copies and are not rewritten, so
an erased account survives in them until they expire: **48 hourly archives locally (about two
days)** plus whatever the off-box bucket keeps (set its lifecycle rule to at most 30 days, and
tell players that number). To stop an erased account coming back from a restore, every erasure
is appended to `<data>/erasures.jsonl` (the SHA-256 of the account key and the random
character ids, never the name). `backup-sqlite.mjs` keeps that file out of the archives and
ships it separately under a fixed name; after ANY restore, before the server boots on it, run
`node dist/tools/replay-erasures.mjs --data <restored data> [--log <off-box erasures.jsonl>]`.
Logs outside the data dir (stdout, journald) are the operator's to rotate, as above.

## Retention summary

- Accounts and characters: kept until the account is erased. Operators who want to expire
  dormant accounts can delete files older than a chosen `lastSeenAt` — the server treats a
  missing account as "never registered".
- Bans: kept until lifted with `/unban`.
- Chat logs and reports: `[moderation] retentionDays`, default 14 days, pruned by the server.
- Resume tokens: at most `[login] resumeWindowSec` (default 300 s), memory only.
- Which character a used-up resume token stood for (a hash of the token): 7 days, memory only.
- Logs: your retention policy; 14 days recommended above.
