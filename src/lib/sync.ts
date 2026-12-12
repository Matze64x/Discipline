/**
 * Syncing with the user's other devices: Keel's (`keel/sync`) with Discipline's format and names
 * (from `keel-module.ts`, where the names are LITERAL: Keel's desktop app uses the same).
 */
import { createSync, type Sync, type SyncReport } from 'keel/sync';
import { notices } from 'keel/ui';
import type { ChangeSummary, DisciplineData } from '../core';
import keelModule, { describeChanges } from '../keel-module';
import type { Workspace } from './workspace.svelte';
import { keelSettings } from './keel-settings';
import { updates } from './updates.svelte';

export { SYNC_NAMES } from '../keel-module';

export type DisciplineSync = Sync<DisciplineData, ChangeSummary>;

/** What a sync brought in, e.g. "Synced with Desktop. Entries: 3 added, 1 changed." */
export function reportSync(report: SyncReport<ChangeSummary>): void {
	notices.info(`Synced with ${report.peer.name}. ${describeChanges(report.changes)}`);
}

/** The sync for where the app runs (the desktop app's, or a phone's or browser's) */
export function makeSync(workspace: Workspace): DisciplineSync {
	// (Keel's change of a phone's Updates choice goes through `updates`, which tells the service worker)
	return createSync({ workspace, format: keelModule.sync.format, names: keelModule.sync.names, report: reportSync, settings: keelSettings.forSync(updates) });
}
