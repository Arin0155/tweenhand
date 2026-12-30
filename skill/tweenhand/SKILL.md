---
name: tweenhand
description: Make or change an animation, motion graphic, kinetic type, launch video, SaaS or product video, animated logo, title, explainer or animated GIF with Tweenhand, a Mac app that the user and Claude both edit in. Use it when the user asks to animate something as a video, also when the app is not named, unless they name another video tool. Also use it to install or update the desktop app, and to report on how Tweenhand did. Not for animation inside a website or app's own code, or for cutting filmed footage.
---

# Tweenhand

A motion graphics app for the Mac. You work through the `tweenhand` tools (their names end in `tweenhand__guide`, `tweenhand__edit` and so on; load them with ToolSearch when they are deferred). The user opens the same project in the desktop app and goes on by hand.

If the tools are missing, run `node "${CLAUDE_PLUGIN_ROOT}/start.mjs" --check`, tell the user what it says is wrong, and stop. After it is fixed they start a new session. Do not build the video another way without asking.

## The desktop app
It is set up once, when the user first wants to open a project by hand and `~/Applications/Tweenhand.app` is not there. Tell them that it downloads about 500 MB and takes a few minutes, and after their yes run this in the background:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/setup-app.ts"`

It makes the app on this Mac and puts it in `~/Applications`. After an update of the plugin the app follows by itself at the next session in which it is closed; the same command does it at once.

## Make a video
1. Call `guide`, then only the topics that this video needs. Read each once a session.
2. Look in the current project for what the video is about: copy, brand colours, fonts, logo, screenshots. Ask only what you cannot find and cannot decide: at most the format and the length.
3. `new_project` in `<current project>/video/<name>`, unless the user says where. Bring files in with `import_asset`.
4. Work in the guide's rounds: `edit` a scene, `look`, `check`, improve the weakest second.
5. Open it for the user: `open -a Tweenhand --args --project "<full path>"`. When the app is already open that only brings it to the front; then they choose the folder with Open.
6. Export only when the user is happy. A simple video: the `export` tool. A rich one (glass, grain, focus blur in full frame) takes that tool over an hour: ask the user to press Export in the app, which takes minutes.

## Spend few tokens
- `read_project` without `layers` first; name only the layers you are about to change.
- One `edit` with all layers of a scene, not one per layer.
- One sheet of 8 to 12 frames before single frames. Crop instead of looking at a full frame twice.
- `catalog` with a word, then `id` for the one you take.

## Note what gets in the way
When a tool refuses something reasonable, something needs a workaround, or the user has to correct the look, add one line to `<current project>/video/tweenhand-notes.md`: what you wanted, what happened, what would have helped. Do it when it happens.

## Report
When the user asks how it went or what to improve, read:
- `~/Library/Application Support/tweenhand/usage.jsonl`: one line for each call, with tool, project `dir`, `ms`, characters `in` and `out` (about 4 to a token), `pictures` in pixels (width x height / 750 tokens each) and `error`.
- the `tweenhand-notes.md` of the projects.
- the project's `history/log.jsonl`: which changes were Claude's and which the user made by hand afterwards.

Sum it with a script, do not read it line by line. Say what cost the most tokens and time, which errors came back, what the user redid by hand, and the few changes to Tweenhand that would help most.
