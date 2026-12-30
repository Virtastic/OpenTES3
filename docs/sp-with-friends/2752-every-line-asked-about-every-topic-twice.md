# 2752: every line of a talk asked the speaker about every topic of the game twice

- **Where:** `DialogueManager::updateActorKnownTopics` (`openmw/apps/openmw/mwdialogue/dialoguemanagerimp.cpp`). **Ticket:** OT3-3703.
- **What:** to know which words of a line are topics, the engine asks the speaker about every topic of the game. In the same call the window
  asks for the list beside the text, and all of them are asked again. By the code: twice in a greeting, for a topic and for a persuasion, three times when a question
  is answered. OpenMW does the same on a desktop.
- **Who:** everybody who talks. **Severity:** unknown: how long one asking takes in the browser was never measured. s2461 (OT3-3697) measures the first and the second talk.
- **Why the second answer is the first:** between the two only the player's own list of known topics grows, and that is no condition of any answer. A result
  script, a changed disposition, a friend's credit and the journal come before the first asking or after the second.
  One condition is no plain look at the state: Detected rolls a die at every asking. Retail asks it in greetings only, never for a topic. A mod's topic that asks it
  gets one roll for line and list, where the two could disagree before.
- **Fix (engine):** the answer is handed on to the list that follows in the same call, once. Which topics are shown as exhausted hangs on the topics just learned, so that is
  still worked out with the list. Everything that starts a new line, runs a script or asks for the list a second time takes the answer back. Greeting, topic and persuasion ask once, an
  answered question twice: its answer is asked before the script runs and the list after it. A refused service asks as before. `?topicsonce=0` is the old way.
- **Left:** the tree of all topic words is built at the first line of a session. Only the first talk has it.
- **Proof:** `topicsonce3703.test.ts` runs the manager's own functions against those of before, over an invented game (480 talks) and over
  Morrowind's own dialogue (60 people, 4 states of the journal each): after every step the list, the look of every topic, what is known, what
  was said and the world must be equal. The conditions there are a stand-in for the engine's own filter,
  and so is the menu that is opened again (436): for that only the text of the function is checked. Written, not run.
  In a game: s2461, "talk first" and "talk again", with nothing and with `S2461_QUERY=topicsonce=0`. Does not ship before.
