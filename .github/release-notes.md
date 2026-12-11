## What's new in 0.3

A quieter, more focused Prism:

- A new flat app icon and a buzzer-amber accent of its own, while Lumen gets its own index-card blue
- Calmer screens: grey chrome, with colour kept for the clues that matter and the one button to press
- The study screen shows today's date and your numbers plainly, with no greeting or decoration
- Lighter type, smaller corners, and no glowing, pulsing or bouncing effects
- Still works with Lumen 0.2 or newer

## Download

| Your Mac | Download |
|---|---|
| Apple Silicon (M1, M2, M3, M4 or newer) | **Prism-macOS-apple-silicon.zip** |
| Intel | **Prism-macOS-intel.zip** |

Not sure which you have? Apple menu → **About This Mac** → look for "Chip" (Apple) or "Processor" (Intel).

## Install

1. Download the zip and double-click it to unzip.
2. Drag **Prism** into your **Applications** folder.
3. Double-click Prism. macOS will say it can't verify the app, because it isn't signed by Apple.
4. Open **System Settings → Privacy & Security**, scroll down, click **Open Anyway** and confirm. You only need to do this once.

If macOS says the app **"is damaged"**, that's the same block, not real damage. Run this once in Terminal:

```
xattr -dr com.apple.quarantine /Applications/Prism.app
```

## Flashcards

Prism turns the clues you save into flashcards in [Lumen](https://github.com/PandaPawn84/lumen). You need **Lumen 0.2 or newer**. Without Lumen, Prism still works as a study tool and notebook; your cards wait until Lumen is installed.

Prism needs an internet connection: questions come from qbreader.org.
