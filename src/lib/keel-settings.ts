/**
 * The settings that are Keel's rather than Discipline's (keel/settings' `KeelSettings`): the Updates
 * choice and the desktop backup file. Keel's desktop app shows and changes them for every app; on
 * desktop they live in `keel-settings.json` in the data folder. Our own settings (`settings.updates`,
 * `settings.backupPath` in localStorage) stay their mirror and the upgrade path: the first desktop
 * start with this version writes the file from them, later starts take the file's values into them.
 *
 * `keelSettings.load()` must finish before the workspace and the updates start (App does this).
 */
import { KeelSettings } from 'keel/settings';
import { settings } from './settings.svelte';

export const keelSettings = new KeelSettings({
	own: {
		get: () => ({ updates: settings.updates, backupPath: settings.backupPath }),
		set: (v) => {
			settings.updates = v.updates;
			settings.backupPath = v.backupPath;
		},
	},
});
