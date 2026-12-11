/**
 * The app's data: Keel's workspace (`keel/workspace`: the working copy in IndexedDB, undo/redo,
 * import/export, the desktop backup file, clearing, other tabs, the sync bases) with Discipline's
 * format and storage names.
 *
 * The storage keys and names are LITERAL: they're on the user's devices, so they never change.
 */
import { Workspace as KeelWorkspace, type ImportCandidate as KeelImportCandidate } from 'keel/workspace';
import { EMPTY_DATA, nowUtcSeconds, parseDiscipline, planImport, serializeDiscipline, type DisciplineData, type ImportPlan, type UtcSeconds } from '../core';
import { hashText } from 'keel/sync';
import { files } from './desktop';
import { keelSettings } from './keel-settings';

export type ImportCandidate = KeelImportCandidate<DisciplineData, ImportPlan>;

export class Workspace extends KeelWorkspace<DisciplineData, ImportPlan, UtcSeconds> {
	constructor() {
		super({
			storage: { layout: 'single', key: 'discipline-workspace-v1' },
			basePrefix: 'discipline-base-v1:',
			channel: 'discipline-workspace',
			hash: hashText,
			now: nowUtcSeconds,
			defaultFileName: 'discipline.json',
			files,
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
			// (Keel's setting: Keel's desktop app changes it too)
			backupPath: keelSettings.backupPathSetting,
		});
	}
}
