/**
 * Syncing with the user's other devices: Keel's (`keel/sync`) with Discipline's format and names.
 *
 * The names are LITERAL: they're on the user's devices (pairings, last synced) and on the wire (the
 * QR code's prefix, the data channel): never change them.
 */
import { createSync, type Sync, type SyncNames, type SyncReport } from 'keel/sync';
import { notices } from 'keel/ui';
import { syncFormat, type ChangeSummary, type DisciplineData } from '../core';
import type { Workspace } from './workspace.svelte';
import { keelSettings } from './keel-settings';
import { updates } from './updates.svelte';

export const SYNC_NAMES: SyncNames = {
	appName: 'Discipline',
	codePrefix: 'DS1',
	channelLabel: 'discipline',
	storageKey: 'discipline-sync-v1',
	lockName: 'discipline-sync',
	lastSyncedKey: 'discipline-last-synced-v1',
};

export type DisciplineSync = Sync<DisciplineData, ChangeSummary>;

/** What a sync brought in, e.g. "Synced with Desktop. Entries: 3 added, 1 changed." */
export function reportSync(report: SyncReport<ChangeSummary>): void {
	const kinds = [
		['habits', 'Habits'],
		['entries', 'Entries'],
	] as const;
	const lines = kinds.flatMap(([kind, label]) => {
		const c = report.changes[kind];
		const counts = [c.added && `${c.added} added`, c.changed && `${c.changed} changed`, c.deleted && `${c.deleted} removed`].filter(Boolean);
		return counts.length ? [`${label}: ${counts.join(', ')}.`] : [];
	});
	if (report.changes.preferences) lines.push('Day and week start changed.');
	notices.info(`Synced with ${report.peer.name}. ${lines.join(' ')}`);
}

/** The sync for where the app runs (the desktop app's, or a phone's or browser's) */
export function makeSync(workspace: Workspace): DisciplineSync {
	// (Keel's change of a phone's Updates choice goes through `updates`, which tells the service worker)
	return createSync({ workspace, format: syncFormat, names: SYNC_NAMES, report: reportSync, settings: keelSettings.forSync(updates) });
}
