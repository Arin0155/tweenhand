# Publishing an update

The work goes on in a private folder. This repository is its public side: without the internal plans, under one clean history.

1. Commit your work on `main` in the working folder.
2. See what would become public: `node scripts/publish.ts`
3. Publish it: `node scripts/publish.ts --push`

Run both in this folder, or ask Claude to do it. The script checks for private words, runs the type check and the engine tests, and pushes. Run `npm run test:app` as well after changes to the app.

There is no version number to raise: `plugin.json` has none on purpose, so Claude Code takes every push as a new version. Whoever turned on auto-update gets it by themselves.

`README.md`, `start.mjs`, `scripts/setup-app.ts` and `.claude-plugin` exist only here. Change them here, commit, and publish.

In a new clone, do this once while everything in the working folder is already public: `git remote add work <working folder>`, then `node scripts/publish.ts --first`.
