# Tweenhand

Motion graphics for the Mac that you and Claude make together. You ask Claude Code for an animation; it builds one, looks at the frames and improves them. You open the same project in the desktop app and change anything by hand. Claude cannot overwrite what you changed without asking you.

It makes kinetic type, product videos, animated logos, titles and GIFs, with a 3D camera, physics, particles, glass, light and sound, and exports MP4, MOV with transparency, GIF and PNG.

## What you need
- A Mac. It is tested on Apple silicon with macOS 27 only.
- [Claude Code](https://code.claude.com) and git (macOS offers to install git the first time you type `git`)
- [Node](https://nodejs.org) 26 or newer (`node -v` shows yours)
- ffmpeg: `brew install ffmpeg`

## Install
In a terminal:

```bash
claude plugin marketplace add Arin0155/tweenhand
```

```bash
claude plugin install tweenhand@tweenhand
```

Or type `/plugin marketplace add Arin0155/tweenhand` and then `/plugin install tweenhand@tweenhand` in Claude Code. Start a new session afterwards.

## First use
1. Ask Claude: *"Make a 6 second animated title that says Hello."*
2. Ask Claude: *"Set up the Tweenhand desktop app."* It downloads about 500 MB once and puts the app in `~/Applications`.
3. Open the project in the app and change it by hand. [All shortcuts](docs/shortcuts.md)

There are finished examples in [clips](clips).

## Updates
In Claude Code: `/plugin`, then **Marketplaces**, **tweenhand**, **Enable auto-update**. New versions then arrive by themselves. To get one now:

```bash
claude plugin marketplace update tweenhand
```

```bash
claude plugin update tweenhand@tweenhand
```

Start a new session afterwards. The desktop app follows at the next session in which it is closed.

## Good to know
- Export rich scenes (glass, grain, focus blur) with the app: it draws on the graphics chip and takes minutes. Claude's own export does not and can take over an hour.
- Effects in a project are shader code. Open projects only from people you trust.
- Nothing is sent anywhere. Claude's tools note which tool ran, for which project folder and how long, in `~/Library/Application Support/tweenhand/usage.jsonl` on your Mac, so you can ask Claude what to improve. You may delete it.
- To remove everything: uninstall the plugin, then delete `~/Applications/Tweenhand.app` and `~/Library/Application Support/tweenhand`.

## Work on the code
```bash
npm ci --ignore-scripts && node node_modules/electron/install.js
```

`npm run app` starts the app. `npm test` runs the engine tests, `npm run test:app` the app tests; run one after the other.

## Licence
The code is under the [MIT licence](LICENSE), the fonts in `clips` and `tests` under the [SIL Open Font License](LICENSE-FONTS.txt).
