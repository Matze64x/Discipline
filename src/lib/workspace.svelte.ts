/**
 * The app's data: Keel's workspace (`keel/workspace`: the working copy in IndexedDB, undo/redo,
 * import/export, the desktop backup file, clearing, other tabs, the sync bases) with Discipline's
 * format and storage names (from `keel-module.ts`, where they're LITERAL).
 */
import { Workspace as KeelWorkspace, type ImportCandidate as KeelImportCandidate } from 'keel/workspace';
import { nowUtcSeconds, type DisciplineData, type ImportPlan, type UtcSeconds } from '../core';
import keelModule from '../keel-module';
import { files } from './desktop';
import { keelSettings } from './keel-settings';

export type ImportCandidate = KeelImportCandidate<DisciplineData, ImportPlan>;

export class Workspace extends KeelWorkspace<DisciplineData, ImportPlan, UtcSeconds> {
	constructor() {
		super({
			// the format and the LITERAL storage names: Keel's desktop app uses the same (keel-module.ts)
			...keelModule.workspace,
			now: nowUtcSeconds,
			files,
			// (Keel's setting: Keel's desktop app changes it too)
			backupPath: keelSettings.backupPathSetting,
		});
	}
}
