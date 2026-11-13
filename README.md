# Prism

A quizbowl study app for macOS. Play a question, see which of the clues you missed actually come up again, write those down, and each one becomes a flashcard in [Lumen](https://github.com/PandaPawn84/lumen).

Questions come from the [qbreader](https://www.qbreader.org) database, so Prism needs an internet connection.

## Download

Get the app from the **[Releases page](../../releases/latest)**: one zip for Apple Silicon Macs, one for Intel. Unzip, drag **Prism** into Applications, and the first time you open it allow it under **System Settings → Privacy & Security → Open Anyway** (it isn't signed by Apple).

For flashcards you also need **Lumen 0.2 or newer**. Without it Prism still works as a study tool and notebook, and your cards wait until Lumen is installed.

## How it works

- **Study**: pick categories, subcategories and qbreader's finer splits (Math, Astronomy, Film, Opera, Economics, Poetry…) plus difficulties, then play tossups (space to buzz) or bonuses. After each question, every sentence is scored against all other questions on the same answer:
  - **Common**: a distinctive phrase in it appears in many other questions. Missed + common clues are highlighted as the ones to learn.
  - **Comes up**: appears in a few.
  - **Rare**: nothing in it repeats. Dimmed.
- **Common clues** (right side): the phrases writers use most for this answer, with how many questions use each and whether it tends to be a lead-in or a giveaway. Click one to see the sentences.
- **Select any words** in a clue to look the phrase up across the whole database (which answers it points to) or to start a clue with those words bold.
- **Clue editor**: frequent phrases start out bold. Rewrite freely, ⌘B to bold, ↵ to save.
- **Clue kinds**: a normal clue, the **Obvious Clue** (the giveaway in your words, listed last), or the **Indicator** (what questions call the answer, like "technique"). The Giveaways tab and the Indicator chips suggest both. Indicators stay in the notebook and don't become cards.
- **Notebook**: every clue as bullets with bold under its answer, by day (like a day's study page) or by subject. Copy as Markdown or save a `.md` file to Downloads.
- **Explore**: the frequency list for a subcategory at your levels. Open any answer to mine its clues without playing a question.

## Flashcards in Lumen

Prism never opens Lumen's cards itself. It leaves each saved clue as a small file in Lumen's inbox folder, and Lumen adds the card: within a few seconds if Lumen is open, or the next time you open it. Editing or deleting a clue in Prism updates or deletes its card. If you delete a card inside Lumen, Prism leaves it deleted.

Cards use a "Quizbowl Clue" note type, go in decks like `Quizbowl::Science`, and are tagged `quizbowl`. Under the Lumen button (top right) you can change the deck name and the card style: clue → answer (default), fill in the bold words, or both.

The inbox format belongs to Lumen and is documented in its repository (`docs/inbox.md`).

## Run from source

Install Python 3.10 or newer, then double-click `Start Prism.command`. Add `--browser` to use your web browser instead of a native window.

To build the app yourself: `./build_mac_app.sh` creates `dist/Prism.app`.

To publish a release: raise `__version__` in `server.py`, commit, and push a tag like `v0.2.0`. GitHub Actions builds both Mac versions and attaches them to a release.

## Files

```
prism_app.py          entry point
server.py             local server (127.0.0.1 only, per-launch token), notebook storage, Lumen inbox
web/text.js           sentence splitting, answer-line parsing, phrase mining
web/api.js            qbreader calls and the local API
web/app.js, app.css   the interface
assets/               app icon (make_icon.py draws it)
build_mac_app.sh      builds dist/Prism.app with PyInstaller
```

Your notebook lives in `~/Library/Application Support/Prism/notebook.json`.

Prism isn't affiliated with qbreader.
