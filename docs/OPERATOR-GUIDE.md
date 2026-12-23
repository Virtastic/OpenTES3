# Running the world: one page

For whoever looks after the world and does not read code. It describes the dashboard from the Christmas release on.
**Bold** is what the screen says; `this type` is something you type; *(owner)* = only owners have it. The dashboard signs you out
after four hours: sign in again, nothing is wrong. "The helper" is your technical person: keep their number on paper, not here.

## Once a day

| Page | Look at | Fine | Not fine |
|---|---|---|---|
| **Live** | the card **World** | green, **up** | red, **crash backoff**: call |
| **Live** | **Disk free** | over 5 GB | under 5 GB: tell the helper today. Under 3 GB: call now |
| **Map**, while people play | **Sim/real** | 0.9 or more | under 0.9 for five minutes: "Slow for everybody", below |
| **Reports** | open ones | none | read the chat under it, **find** the player, then **close** it |
| **Logs** *(owner)* | choose **the world**, type `flush_failed`, press Enter | **Nothing logged yet.** | any line: characters are not being saved. Call now, restart nothing |
| **Metrics** *(owner)* | choose **the world**, find `opentes3_simpeer_crashed_total` | 0 | higher every day: tell the helper |

**Normal:** many yellow lines in the log, wrong invite codes, **slow** or **starting** on the Map for a minute, **idle** where nobody is.

## Tell players something: Broadcasts & maintenance

- **Send to everyone** puts your sentence into the chat of all who are playing, at once. It cannot be taken back.
- **Save message** (**Message of the day**) does the same, and shows it to everybody who joins, until the next restart.

## Let people in, send people out

**Invite** *(owner)*: **Live**, card **Invite link**, **Copy**, send it. The server takes about 20 codes an hour, right or wrong; so do not
invite a hundred people for the same minute.

On **Players**, search by name or place, and be sure of the name. Mildest first:

| Button | What happens | Undo |
|---|---|---|
| **mute** | at once, without asking. They play on but cannot chat **until you lift it** | **unmute** |
| **kick** | at once, without asking. They can come straight back | none needed |
| **ban** | asks how long and why. They read your reason | card **Bans**: account name, **Unban** |

## When something is wrong

Typed lines go on the page **Players**, card **Anything else**, then **Run**; the answer is under **Output**.

| What | Do |
|---|---|
| **Slow for one person** | their computer or line; reloading the page often helps |
| **Slow for everybody** *(owner)* | Over the list of players stands, for example, "40 of 100". Note both. Type `live maxPlayers 40`: nobody is sent away, newcomers wait. Well again: the same with 100. Do not restart |
| **Full** | nothing: people wait in line and come in by themselves |
| **"The world is recovering"** | it mends itself; longer than five minutes: call |
| **Somebody is stuck** | `unstick "Their Name" stuck` sends them out; they come back at a safe place |
| **The site is down** | Try a phone without Wi-Fi: if it opens there, it is your line. Else wait five minutes, it starts again by itself after a crash. Then call |
| **The helper asks for a restart** *(owner)* | `restart 5 -- back in a few minutes` warns everybody for five minutes; `restart cancel` stops it |

**A quest thing is gone after somebody tried to put it down.** Such things cannot be put on the ground; on a bad line one can vanish for good. Ask
them first to look where they tried it. *(owner)* **Logs**, **the world**, type `bound_drop_refused`, press Enter: the line with their name also has the
thing's id, after `recordId=`. (That line comes with every such try; alone it means nothing.) Then, on **Players**, `inventory "Their Name" the_id`: the thing
with `x1` behind it means they still have it, stop here; `0 stack(s)` means it is gone. Then `restoreitem "Their Name" the_id 1 live lost when put down`
gives it back, once. They need not leave.

## Call the helper at once

- The site or the dashboard is down for more than five minutes, or **World** is red.
- `flush_failed` is in the log, less than 3 GB of disk is free, or several people have lost things.
- **Admin sessions** *(owner)* shows somebody you do not know: press **revoke** first.
- A box says **Configuration was rolled back**.

Say when (with the time zone), who, what they did and what they saw, with a picture. Never send codes, passwords or addresses.

## Never press, unless the helper is with you

- **erase** on **Accounts**: the person and all their characters are gone for good.
- **Reset cell**: wipes a place for everybody, for good. **respawn here**: moves where everybody wakes up after death.
- **Turn maintenance mode on**: throws everybody out and stays on, even after a restart, until you turn it off.
- **New code**: links you have sent stop working for new players. **IP-ban**: shuts out a whole household or school.
- **Set rank**, **set password**, **Dashboard access**: they hand out power over the world.
- **Look up / repair** with a stage filled in, and **Give**: they change somebody's game.
- All of **Configuration**, **Content** and **Danger zone**. **Download backup** is there too: that file holds everybody's data.
