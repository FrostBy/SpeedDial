# SpeedDial privacy and permissions

SpeedDial has no account system, analytics endpoint or hosted sync service. You decide which links to save and where to keep backup files.

## Local data

Chrome extension storage holds your groups, links, screenshots, uploaded images, backgrounds, preferences and trash. Deleted items are available in Trash for seven days. Previous copies can still contain deleted items.

IndexedDB holds the backup folder handle, backup status and a local safety snapshot for recovery after bulk changes. Session storage can temporarily associate an opened tab with a failed preview that needs another attempt.

The address field queries Chrome history as you type. Suggestions appear in the editor. Selecting one saves its URL and title when you save the tile. SpeedDial does not upload your history or search text to a suggestion service.

## Network activity

- Opening a link or capturing a preview loads the site in Chrome. This can use your signed-in session and load third-party content. Screenshots may contain private information. Manual and batch captures use visible windows. A failed automatic preview may be retried when you open that tile from SpeedDial.
- Automatic previews for new tiles and scheduled updates load sites in a temporary minimized window. After a successful capture, SpeedDial tries to return the tab to a blank extension page. This can reduce clutter in Chrome history searches. Chrome can still record individual visits and increase visit counts, even when a URL is absent from search results. SpeedDial does not delete browsing history.
- Looking up artwork requests the page and candidate images from their hosts. Loading an image by URL contacts the image host. These fetches omit credentials and referrers.
- Choosing Google Images opens a Google search for the site's hostname. Google receives that query.

## Permissions

| Chrome permission | Purpose |
| --- | --- |
| `storage`, `unlimitedStorage` | Keep collections and potentially large images locally. |
| `history`, `favicon` | Suggest visited addresses and show site icons. |
| `activeTab` | Read the current page title and address when you use the toolbar button. |
| `scripting` | Check that the same main document is still open during a preview, including a retry when you open a tile. Return the temporary automatic capture tab to the blank extension page. |
| `<all_urls>` | Capture previews and retrieve artwork across sites chosen by the user. |
| `alarms` | Check scheduled previews, backups and maintenance tasks. |
| `downloads` | Save fallback snapshots, check their download status and remove older fallback files created by SpeedDial. |
| `offscreen` | Prepare a local file for the background download when no extension page is open. |

## Backups and removal

Exports and automatic snapshots are **unencrypted JSON**. They may include private URLs, screenshots, settings and deleted items. Folder permissions are separate from the snapshot. Automatic backups write to a folder you select and rotate files created by that backup configuration. Any syncing of that folder depends on your own software.

If the selected folder becomes inaccessible, scheduled backups use the `SpeedDial/` subfolder of Chrome's download directory. This directory may be on a different drive or have different sharing settings. Download records can appear in Chrome. Clearing those records can prevent SpeedDial from identifying older files for cleanup.

Removing the extension clears its browser storage. Delete exported files, backup files and any synced copies separately if you no longer want them.
