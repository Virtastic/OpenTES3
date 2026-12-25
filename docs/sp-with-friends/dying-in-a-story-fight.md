# Dying in the middle of a story fight

The original ends at a death and loads a save. Here the game goes on, so every quest meets a case its authors never had. This is what a death does in the fights of the three games. **run** = played on the real server with model pages and a model
simulator (`server/bots/dyingmidfight.ts`; no walking, no scripts, a kill is one report); **read** = by the scripts and our code. Nothing here was played in a running game.

## What holds everywhere

- **The wait:** 60 s lying there, then up in the town last visited (outside the temple), else at the server's own point. In the Clockwork City and in Hircine's glacier, while the quest is open, at that place's own entry (692). Leaving the
  game while dead does not shorten or lengthen it: whoever comes back lies there for the rest of it (run, with a wait of one second).
- **What is carried is kept,** all of it (run), and worn as before (read); Keening and Sunder leave the hand if Wraithguard is not on (2261). A second death within five minutes, from level 5 on, comes back with half the bars.
- **The enemy** a quest set on the player is theirs again when they are back in his cell (1378), whole. A fight the player began themselves is over when they die: he stands where he stood, and can be struck again.
- **The friend's win** counts for whoever lies there dead (693), and for whoever has struck him too (run). Two make an exception, Dagoth Endus and the Udyrfrykte: they have more to say or do in the dead one's own story, so without a blow
  of their own the win is not theirs (1180). They win their own later: the Udyrfrykte at once (run), Endus when he stands again (read).
- **Whoever has already got up in another place** does not have the friend's win (run), unless they had struck too (read), and fights their own.
- **A stranger's win** is the stranger's only (run). He stands for whoever still needs him, or stands up again (next section).
- **The script's one-time parts** are the character's and are not played again: a message shown, a line said, a door barred, a helper called.

## Fight by fight

31 fights, seven cases each, 217 plays, a new world for each of the seven. In all of them everybody came back, nobody lost anything carried, and every blow that could land counted for whoever struck it.

| Whom you fight | Alone: you are back in his cell | A friend or a stranger won while you were away | All |
|---|---|---|---|
| Private from the first blow: Karrod, both liches (Barilzar, Gedna Relvel), Draugr Lord Aesliip, Falx Carius and Tharsten Heart-Fang in the glacier, Graring, Hidar, Bolvyn Venim, Orvas Dren, Umbra, Trebonius, Varus Vatinius, Sjoring Hard-Heart | stands, and wants to fight again if his script had said so | stands for you, your own win counts | run |
| One body for everybody, and he stands for you all the same: Dagoth Ur (first form), the Imperfect, Gaenor, Toralf, the wolf giver, Hels' assassin | stands | stands, your own win counts | run |
| One body for everybody: the seven ash vampires of the citadels, Dagoth Ur (second form) | stands | lies dead at first and stands up about four minutes later (1720) | run; the four minutes read |
| Almalexia | stands, you come back inside the Clockwork City | stands; after a friend's win she lay there dead for five seconds and then stood up for you (1470), your own win counts | run |
| Shown only by their own script: Dagoth Gares, the Udyrfrykte | not to be seen in the model, which runs no scripts; the win counts | the same | run in part |
| Karstaag and his troll in the ceremony | not placed in the game files, a script brings them | | read |

**Leaving the game while dead** (31 plays): all came back, with all they carried, and could win. In the Clockwork City and the glacier the server may not know yet where a page that is still loading stands, and sends it to the town; eight
seconds after the login it brings whoever was sent in there back to the arrival spot (1557; read, the play ended before that).

**Graring and Hidar:** one thing more in the pack after the return than before, a pick the quest still owed them and gave at the login. Nothing is lost.

## What is not so good, and stays

- A vampire who burned outdoors gets up outside the temple door by day: 5 health a second, so 6 to 10 s to reach a door. Nothing is lost, but whoever is not at the keyboard dies again every minute until dusk (read).
- An enemy who attacks on sight and stands beside the place of the return kills again: [2430](2430-killed-again-at-the-respawn-point.md).
- Karrod's private copy is as weak as he was paid to be, after every death too. What the bargain takes of his health and fatigue lands on the body everybody shares: [2260](2260-karrod-paid-to-lose-fought-at-full-strength.md).
