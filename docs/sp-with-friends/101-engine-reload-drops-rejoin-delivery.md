# 101: The engine-watch reload after a deploy dropped what the rejoin was still delivering

| | |
|---|---|
| Category | browser (reload), network (restart/resume), persistence, items, barter |
| Severity | medium: every deploy that changes the engine, for anyone mid-action at the restart |
| Who | every player connected across a deploy (a hotfix restart with a new engine hash) |
| Status | fixed, unbaked (engine: play/index.html) |
| Ticket | OT3-1555 (child of OT3-1063) |

## Where

`play/index.html`, the OT3-1492 engine watch. On a rejoin after a drop it fetches the page, and if the served engine
changed it reloaded at once (`location.reload()` in the fetch's `then`), about 0.1 s after `Joined`.

## What

The reload throws away the client's memory just as the rejoin starts to deliver it:
- the one-shot outbox (`outbox.lua`, in memory only), which replays after the resume what the dying socket swallowed:
  a journal stage, a story global, a container take, a `BarterDone`;
- the 1 s identity/spellbook diffs for the last second before the restart;
- a barter, container or dialogue window open across the restart. The `BarterDone`, the merchant's stock diff and the
  purse delta leave only when the window closes (`objects.onBarterClose`). Reloaded with it open, the trade never
  reached the server: the buyer's declared pack (bought items, less gold) did, so the items read as unexplained, and the
  merchant kept both the stock and the purse.

## How to reproduce

Open a merchant's barter window and buy something. Then have the server restart with a new engine (a deploy). The tab
resumes and reloads at once, and the trade is gone from the merchant's side. The same happens to a quest stage written
in the second before the restart. engineWatch.test.ts fails on the old page.

## Fix

The reload waits for a settled session: `Joined` for 3 s, `outboxDepth` 0 (every replay acknowledged), and no game
window (`uiMode` none) and no page overlay (`__omwUiHold`) for 3 s. After that it lets the IDB sync go idle (up to 3 s)
and reloads. A wait longer than 10 min (a window left open) reloads anyway. No HUD text.

## Read in the same pass, no defect

- Graceful restart: the gateway forwards SIGTERM, the worlds park resume tickets in resume.json, and the outbox's
  applied seq lives in the doc (flushed on shutdown). Player trades swap only when both sides accept (nothing is in
  escrow mid-trade). The reconnect hold blocks canvas clicks (uiHold).
- Low-fps client: the movement envelope is measured over a window, and post-stall bursts keep the anchor (OT3-278 F4).
  Damage is the peer's.
- Suspended tab: protocol pongs are answered by the browser while the page's JS is frozen. OS sleep drops the socket
  after 50 s, and combat linger keeps a hurt body. A non-driving player's peer bars are ignored except for a death, and
  the wake resumes inside 300 s or logs in afresh. Not played.
