# SpeedDial

**English** | [Русский](README.ru.md)

SpeedDial replaces Chrome's new tab page with a grid of links. Organize sites into groups, choose your own previews and keep a portable copy of the collection in a folder you control. No account, ads or subscription.

![Default grid with four links and two empty slots](docs/images/new-tab-en.png)

The grid shows four example links added with preview capture disabled, so the tiles show initials.

<details>
<summary>First launch and settings</summary>

![Empty group on first launch](docs/images/first-launch-en.png)

![SpeedDial settings](docs/images/settings-en.png)

</details>

## Install in Chrome

1. Download the Chrome ZIP from [Releases](https://github.com/FrostBy/SpeedDial/releases) and extract it to a permanent folder.
2. Open `chrome://extensions`, enable **Developer mode** and click **Load unpacked**.
3. Select the extracted folder containing `manifest.json`. Open a new tab.

On first launch, you get one empty group with a row of placeholders.

To update, export a backup first. Replace the files in the same folder and click **Reload** on the existing extension. Removing the extension can erase its local data.

## Make it yours

- Click an empty tile or use the toolbar button to save the current page. Start typing an address to see suggestions from Chrome history.
- Drag tiles between groups. Right-click a group or tile for more actions. Search across groups from the top bar.
- Choose screenshots, local images or artwork from a site. Lock a preview to keep automatic updates from replacing it.
- Adjust tile dimensions, spacing and backgrounds. Set the position, visibility, color and size of titles and URLs independently.
- Choose English, Russian or the browser language in **Settings → General**. Unsupported languages fall back to English.

## Back up and restore

Open **Settings → Data** to export a full JSON snapshot or import an FVD Speed Dial JSON export. SpeedDial snapshots include groups, tile order, previews, backgrounds, settings and trash. Restore everything or select groups and settings.

For automatic backups, choose a folder, a check interval and the number of copies to keep. Choose a separate disk or a folder you already sync to protect against drive failure. Check the last successful backup and keep the JSON private. After moving to a new profile, grant access to the folder again.

If Chrome loses access to your chosen folder, SpeedDial saves **unencrypted JSON** in `SpeedDial/` under Chrome’s download directory. To restore one, open **Settings → Data → Import and export** and select the JSON file. Grant folder access again to check the latest collection immediately. A successful check can reuse an unchanged snapshot, so the check date and file date can differ.

Deleted items are recoverable from Trash for seven days. [Privacy and permissions](PRIVACY.md) explains what stays in Chrome and when SpeedDial contacts a site.

## Development

Use Node.js 26 and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Run `pnpm typecheck` and `pnpm test` before submitting changes. `pnpm build:dev` creates an unpacked build in `.output/chrome-mv3-dev/`. Use `pnpm build` for production or `pnpm zip` to package a Chrome release.

The new tab, settings, popup and service worker live in `entrypoints/`. Shared logic and Node tests live in `src/`. Use synthetic data for screenshots and test imports.

[MIT license](LICENSE)
