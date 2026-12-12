/**
 * Discipline's module for Keel's desktop app (src/keel-module.ts): Keel accepts it, and its names and
 * keys are the LITERAL ones on the user's devices (the app's Workspace and sync take them from it).
 */
import { checkKeelModule } from 'keel/module';
import { describe, expect, it } from 'vitest';
import keelModule from '../src/keel-module';
import { EMPTY_DATA, syncFormat } from '../src/core';

describe('keel-module', () => {
	it('is a module Keel accepts', () => {
		expect(checkKeelModule(keelModule)).toBe(keelModule);
	});

	it('has the literal names and keys on the user’s devices', () => {
		const { workspace, files, sync } = keelModule;
		expect(workspace.storage).toEqual({ layout: 'single', key: 'discipline-workspace-v1' });
		expect([workspace.basePrefix, workspace.channel, workspace.defaultFileName]).toEqual(['discipline-base-v1:', 'discipline-workspace', 'discipline.json']);
		expect(files).toEqual({ fileTypeName: 'Discipline file', backupFileName: 'discipline-backup.json' });
		expect(sync.names).toEqual({
			appName: 'Discipline',
			codePrefix: 'DS1',
			channelLabel: 'discipline',
			storageKey: 'discipline-sync-v1',
			lockName: 'discipline-sync',
			lastSyncedKey: 'discipline-last-synced-v1',
		});
		expect(sync.format).toBe(syncFormat);
	});

	it('describes what a round brought in', () => {
		const none = { added: 0, changed: 0, deleted: 0 };
		expect(keelModule.describe!({ habits: none, entries: { added: 3, changed: 1, deleted: 0 }, preferences: false })).toBe('Entries: 3 added, 1 changed.');
		expect(keelModule.workspace.format.isEmpty(EMPTY_DATA)).toBe(true);
	});
});
