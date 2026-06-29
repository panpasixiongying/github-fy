# GitHub Chinese Browser Extension

This is a Manifest V3 browser extension port of the GitHub Chinese userscript. It translates common menus, titles, buttons, and UI hints on the main GitHub website with a bundled local dictionary.

## Features

- Runs only on `https://github.com/*`.
- Loads the bundled `locals.js` dictionary locally, without remote script injection.
- Handles dynamic translation after GitHub Turbo navigation.
- Translates the React GlobalNav header and portal menus.
- Provides an extension popup for toggling regexp translation, description translation, and missed-term recording.
- Proxies repository description translation requests through the background service worker.

## Installation

1. Open the Chrome or Edge extensions page.
2. Enable Developer mode.
3. Choose "Load unpacked".
4. Select this project directory.

## Permissions

- `storage`: stores extension settings and missed terms.
- `https://github.com/*`: injects the content script and translates GitHub pages.
- `https://fanyi.iflyrec.com/*`: sends optional repository description translation requests.

## Files

- `manifest.json`: extension manifest, scoped to the main GitHub site.
- `locals.js`: bundled dictionary from `maboloshi/github-chinese`.
- `content.js`: page translation logic.
- `background.js`: remote description translation proxy.
- `popup.html` / `popup.css` / `popup.js`: extension settings and missed-term export UI.

## Differences From The Userscript

- Removes `gist.github.com`, `skills.github.com`, `education.github.com`, and `www.githubstatus.com`; only `github.com` is translated.
- Replaces `GM_getValue` / `GM_setValue` with `chrome.storage.local`.
- Replaces `GM_xmlhttpRequest` with a background service worker.
- Replaces userscript menu commands with an extension popup.

## Source And License

The original userscript and dictionary come from [maboloshi/github-chinese](https://github.com/maboloshi/github-chinese). This browser extension port keeps the GPL-3.0 license.

