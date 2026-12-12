/**
 * Discipline's data for Keel's desktop app (keel/module), which syncs it in the app's place while the
 * app is closed: the data format and merge, the stored keys and the sync names. The app's own
 * `Workspace`, `DesktopFiles` and `createSync` take their values from here, so the two can't drift.
 *
 * Plain TypeScript, built on its own into `keel-module.js` (vite.config.ts): only the core and
 * `keel/sync/core`, no Svelte, DOM or Tauri.
 *
 * Every name and key here is LITERAL: they're on the user's devices (IndexedDB, files, pairings) and
 * on the wire (the QR code's prefix, the data channel): never change them.
 */
import { defineKeelModule } from 'keel/module';
import { hashText } from 'keel/sync/core';
import type { SyncNames } from 'keel/sync/core';
import { EMPTY_DATA, parseDiscipline, planImport, serializeDiscipline, syncFormat, type ChangeSummary, type DisciplineData, type ImportPlan } from './core';

export const SYNC_NAMES: SyncNames = {
	appName: 'Discipline',
	codePrefix: 'DS1',
	channelLabel: 'discipline',
	storageKey: 'discipline-sync-v1',
	lockName: 'discipline-sync',
	lastSyncedKey: 'discipline-last-synced-v1',
};

/** What a sync round brought in, e.g. "Entries: 3 added, 1 changed." ('' for nothing) */
export function describeChanges(changes: ChangeSummary): string {
	const kinds = [
		['habits', 'Habits'],
		['entries', 'Entries'],
	] as const;
	const lines = kinds.flatMap(([kind, label]) => {
		const c = changes[kind];
		const counts = [c.added && `${c.added} added`, c.changed && `${c.changed} changed`, c.deleted && `${c.deleted} removed`].filter(Boolean);
		return counts.length ? [`${label}: ${counts.join(', ')}.`] : [];
	});
	if (changes.preferences) lines.push('Day and week start changed.');
	return lines.join(' ');
}

export default defineKeelModule<DisciplineData, ImportPlan, ChangeSummary>({
	keelModule: 1,
	workspace: {
		format: {
			empty: EMPTY_DATA,
			parse: parseDiscipline,
			serialize: serializeDiscipline,
			planImport,
			// (clearing would lose data a newer version wrote: updating the app helps)
			isNewer: (errors) => errors[0]?.path === 'version' && errors[0].message.includes('newer version'),
			// (no data, e.g. just cleared: the backup keeps the last data instead)
			isEmpty: (d) => d.habits.length + d.entries.length === 0,
			// the day and week start stay, if the data could be read (null: it couldn't)
			cleared: (current) => (current === null || current.preferences === EMPTY_DATA.preferences ? EMPTY_DATA : { ...EMPTY_DATA, preferences: current.preferences }),
		},
		storage: { layout: 'single', key: 'discipline-workspace-v1' },
		basePrefix: 'discipline-base-v1:',
		channel: 'discipline-workspace',
		hash: hashText,
		defaultFileName: 'discipline.json',
	},
	files: { fileTypeName: 'Discipline file', backupFileName: 'discipline-backup.json' },
	sync: { format: syncFormat, names: SYNC_NAMES },
	describe: describeChanges,
});
