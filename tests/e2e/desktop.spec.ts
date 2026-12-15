/**
 * The desktop app's files (import, export, the backup file), run in a normal browser against a
 * fake Tauri backend: an in-memory "disk" (kept in sessionStorage, so it survives reloads like a
 * real disk), file dialogs that return a configured path, and a window whose closing the test
 * requests like the user would. Matches @tauri-apps/api 2.x's IPC (invoke, transformCallback,
 * plugin:event|listen, plugin:dialog|open/save/message, plugin:window|destroy).
 */
import { expect, test, type Page } from '@playwright/test';
import { fileAction, openSettings, settingsPane, waitForApp } from './app';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIXTURE = readFileSync(fileURLToPath(new URL('../fixtures/example.json', import.meta.url)), 'utf8');
const FILE = '/home/user/Sync/discipline.json';
const BACKUP = '/home/user/Backups/discipline-backup.json';

interface Fake {
	disk: Record<string, string>;
	writes: string[];
	dialogPath: string | null;
	/** How many file dialogs were shown */
	dialogs: number;
	failWrites: boolean;
	destroyed: boolean;
	/** The answer to the next "replace?" question */
	replace: boolean;
	asked: string[];
	/** keel-settings.json in the data folder (null: none yet) */
	keelSettings: string | null;
	/** What was written to it, in order */
	keelSettingsWrites: string[];
	/** Reading keel-settings.json fails (e.g. a version without the command) */
	failKeelSettings: boolean;
	/** The crate's file store (keys → JSON text; null: none yet); off: no store commands (a version before it: IndexedDB) */
	fileStore: boolean;
	store: Record<string, string> | null;
	revisions: Record<string, number>;
	fire(event: string): void;
	save(): void;
}

async function installFakeTauri(page: Page) {
	await page.addInitScript(
		({ file, content }) => {
			const stored = sessionStorage.getItem('fake');
			const callbacks: Record<number, (payload: unknown) => void> = {};
			const listeners = new Map<number, string>();
			let nextId = 1;
			const fake = {
				disk: { [file]: content } as Record<string, string>,
				writes: [] as string[],
				dialogPath: file as string | null,
				dialogs: 0,
				failWrites: false,
				destroyed: false,
				replace: true,
				asked: [] as string[],
				keelSettings: null as string | null,
				keelSettingsWrites: [] as string[],
				failKeelSettings: false,
				fileStore: false,
				store: null as Record<string, string> | null,
				revisions: {} as Record<string, number>,
				...(stored ? JSON.parse(stored) : {}),
				fire: (event: string) => listeners.forEach((name, id) => name === event && callbacks[id]?.({ event, id, payload: null })),
				save: () => sessionStorage.setItem('fake', JSON.stringify(fake)),
			};
			const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
				'plugin:dialog|open': () => (fake.dialogs++, fake.save(), fake.dialogPath),
				'plugin:dialog|save': () => (fake.dialogs++, fake.save(), fake.dialogPath),
				// `ask` (Yes/No buttons)
				'plugin:dialog|message': ({ message }) => {
					fake.asked.push(message as string);
					fake.save();
					return fake.replace ? 'Yes' : 'No';
				},
				file_exists: ({ path }) => fake.disk[path as string] !== undefined,
				read_file: ({ path }) => {
					const text = fake.disk[path as string];
					if (text === undefined) throw `Can't read ${path}: No such file or directory`;
					return text;
				},
				write_file: ({ path, contents }) => {
					if (fake.failWrites) throw `Can't write ${path}: No space left on device`;
					fake.disk[path as string] = contents as string;
					fake.writes.push(path as string);
					fake.save();
				},
				data_location: () => ['/home/me/Discipline-data', true],
				keel_settings_read: () => {
					if (fake.failKeelSettings) throw 'unknown command keel_settings_read';
					return fake.keelSettings;
				},
				keel_settings_write: ({ text }) => {
					fake.keelSettings = text as string;
					fake.keelSettingsWrites.push(text as string);
					fake.save();
				},
				// (the crate's desktop::store, as Keel's workspace-desktop.spec.ts fakes it: ops in order, the revision check)
				workspace_open: () => {
					if (!fake.fileStore) throw 'unknown command workspace_open';
					return { fresh: fake.store === null };
				},
				workspace_read: ({ keys, prefixes }) => {
					const s = fake.store ?? {};
					return {
						values: Object.fromEntries((keys as string[]).filter((k) => k in s).map((k) => [k, s[k]])),
						ranges: Object.fromEntries((prefixes as string[]).map((p) => [p, Object.entries(s).filter(([k]) => k.startsWith(p))])),
					};
				},
				workspace_commit: ({ check, ops }) => {
					const s = { ...(fake.store ?? {}) };
					const r = { ...fake.revisions };
					const { key, revision } = check as { key: string; revision: number };
					if ((r[key] ?? 0) !== revision) throw 'keel:stale';
					for (const op of ops as ({ put: string; value: string; revision?: number } | { delete: string } | { deletePrefix: string })[]) {
						if ('put' in op) {
							s[op.put] = op.value;
							if (op.revision === undefined) delete r[op.put];
							else r[op.put] = op.revision;
						} else if ('delete' in op) {
							delete s[op.delete];
							delete r[op.delete];
						} else for (const k of Object.keys(s)) if (k.startsWith(op.deletePrefix)) (delete s[k], delete r[k]);
					}
					fake.store = s;
					fake.revisions = r;
					fake.save();
					return null;
				},
				// an installed copy (it updates itself: Settings → App has the Updates choice), up to date
				updater_status: () => ({ mode: 'installed', version: '2026.1201.1', problem: null }),
				updater_check: () => null,
				'plugin:event|listen': ({ event, handler }) => (listeners.set(handler as number, event as string), handler),
				'plugin:event|unlisten': ({ eventId }) => void listeners.delete(eventId as number),
				'plugin:window|destroy': () => {
					fake.destroyed = true;
					fake.save();
				},
			};
			Object.assign(window, {
				fake,
				__TAURI_INTERNALS__: {
					metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
					invoke: async (cmd: string, args: Record<string, unknown>) => {
						const command = commands[cmd];
						if (!command) throw `unknown command ${cmd}`;
						return command(args);
					},
					transformCallback: (callback: (payload: unknown) => void) => {
						const id = nextId++;
						callbacks[id] = callback;
						return id;
					},
				},
				__TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
			});
		},
		{ file: FILE, content: FIXTURE },
	);
}

/** Runs `change` on the fake (in the page) and saves it */
async function onFake(page: Page, change: string, arg: unknown = null) {
	await page.evaluate(
		({ change, arg }) => {
			const fake = (window as unknown as { fake: Fake }).fake;
			new Function('fake', 'arg', change)(fake, arg);
			fake.save();
		},
		{ change, arg },
	);
}
const fakeState = (page: Page) => page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { fake: Fake }).fake)) as Fake);
/** How many habits a file on the fake disk has (null: no such file) */
const habitsIn = async (page: Page, path: string) => {
	const text = (await fakeState(page)).disk[path];
	return text === undefined ? null : (JSON.parse(text) as { habits: unknown[] }).habits.length;
};
/** The shown profile's backup file: the setting's path with the start of its data set id (Keel 51ff5f3) */
const backupFile = (page: Page) => page.evaluate(() => (window as unknown as { __disciplineTest: { workspace: { backupPath: string | null } } }).__disciplineTest.workspace.backupPath);
/** How many habits the shown profile's backup file has */
const backedUp = async (page: Page) => habitsIn(page, (await backupFile(page))!);
/** The backup file as Settings shows it */
const BACKUP_SHOWN = /\/home\/user\/Backups\/discipline-backup \([0-9a-f]{12}\)\.json/;

async function importFile(page: Page) {
	await fileAction(page, 'Import');
	const dialog = page.getByRole('dialog', { name: 'Import “discipline.json”' });
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(dialog).toBeHidden();
	await expect(habitList(page).getByRole('option')).toHaveCount(3);
}

async function chooseBackup(page: Page) {
	await onFake(page, 'fake.dialogPath = arg', BACKUP);
	await (await openSettings(page, 'Data')).getByRole('button', { name: 'Choose…' }).click();
	await expect(page.getByRole('dialog', { name: 'Settings' })).toContainText(BACKUP_SHOWN);
	await page.keyboard.press('Escape');
}

const habitList = (page: Page) => page.getByRole('listbox', { name: 'Habits', exact: true });

/** A change: adds a habit */
async function addHabit(page: Page, name: string) {
	await page.keyboard.press('n');
	await page.keyboard.type(name);
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toBeHidden();
}

test.skip(({ hasTouch }) => hasTouch === true, 'the desktop app');

test.beforeEach(async ({ page }) => {
	await installFakeTauri(page);
	await page.goto('/');
	await waitForApp(page);
	await page.getByRole('button', { name: 'Habits', exact: true }).click();
});

test('import with a preview, and export where the user chooses', async ({ page }) => {
	await importFile(page);
	await expect(page.getByRole('button', { name: 'Undo import' })).toBeVisible();

	await addHabit(page, 'Added on the desktop');
	await onFake(page, 'fake.dialogPath = arg', '/home/user/export');
	await fileAction(page, 'Export');
	await expect(page.getByRole('status')).toContainText('Exported.');
	// the extension is added
	expect(await habitsIn(page, '/home/user/export.json')).toBe(4);
});

test('a canceled dialog changes nothing', async ({ page }) => {
	await onFake(page, 'fake.dialogPath = null');
	await fileAction(page, 'Import');
	await fileAction(page, 'Export');
	// (both dialogs were shown and answered, and nothing followed)
	await expect.poll(async () => (await fakeState(page)).dialogs).toBe(2);
	await expect(page.getByRole('dialog')).toBeHidden();
	expect((await fakeState(page)).writes).toEqual([]);
});

test('the backup file: written when chosen, after changes, and when the window closes', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	// written right away
	expect(await backedUp(page)).toBe(3);

	// a few seconds after a change
	await addHabit(page, 'First');
	expect(await backedUp(page)).toBe(3);
	await expect.poll(() => backedUp(page), { timeout: 8000 }).toBe(4);

	// closing writes a pending backup at once, then closes the window
	await addHabit(page, 'Second');
	await page.evaluate(() => (window as unknown as { fake: Fake }).fake.fire('tauri://close-requested'));
	await expect.poll(async () => (await fakeState(page)).destroyed).toBe(true);
	expect(await backedUp(page)).toBe(5);
	// the original file was only read
	expect((await fakeState(page)).writes.filter((p) => p === FILE)).toEqual([]);
});

test('a failing backup shows, and the next change tries again', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	await onFake(page, 'fake.failWrites = true');
	await addHabit(page, 'Not backed up yet');
	await expect(page.getByRole('alert')).toContainText("The backup file couldn't be written: Can't write", { timeout: 8000 });

	// it stays until dismissed or fixed
	await page.waitForTimeout(6500);
	await expect(page.getByRole('alert')).toBeVisible();
	await page.getByRole('alert').getByRole('button', { name: 'Dismiss' }).click();
	await expect(page.getByRole('alert')).toBeHidden();
	await addHabit(page, 'Still not backed up');
	await expect(page.getByRole('alert')).toBeVisible({ timeout: 8000 });

	await onFake(page, 'fake.failWrites = false');
	await addHabit(page, 'Backed up again');
	await expect(page.getByRole('alert')).toBeHidden({ timeout: 8000 });
	expect(await backedUp(page)).toBe(6);
});

test('changes made before restarting are backed up after the restart', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	await onFake(page, 'fake.failWrites = true');
	await addHabit(page, 'Typed, then the app was gone');
	await onFake(page, 'fake.failWrites = false');
	await page.reload();
	await expect.poll(() => backedUp(page), { timeout: 8000 }).toBe(4);
});

test('deleting the only profile leaves the backup file as it was', async ({ page }) => {
	// (waits on purpose: the backup is written seconds after a change)
	test.slow();
	await importFile(page);
	await chooseBackup(page);
	const deleted = (await backupFile(page))!;
	expect(await habitsIn(page, deleted)).toBe(3);
	await (await openSettings(page, 'Data')).getByRole('button', { name: 'Delete…' }).click();
	const confirm = page.getByRole('dialog', { name: 'Delete “Mine”?' });
	await expect(confirm).toContainText('Its backup file stays.');
	await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('region', { name: 'New profile' })).toBeVisible();
	// not even after a while, on closing, or after a restart
	await page.waitForTimeout(3500);
	await page.reload();
	await waitForApp(page, { profile: false });
	await page.waitForTimeout(3500);
	expect(await habitsIn(page, deleted)).toBe(3);
	// a new profile's next change is backed up as usual, into its own file
	await waitForApp(page);
	await page.getByRole('button', { name: 'Habits', exact: true }).click();
	await addHabit(page, 'Starting over');
	await expect.poll(() => backedUp(page), { timeout: 8000 }).toBe(1);
	expect(await backupFile(page)).not.toBe(deleted);
	expect(await habitsIn(page, deleted)).toBe(3);
});

test('the backup can be turned off', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	const settings = await openSettings(page, 'Data');
	await settings.getByRole('button', { name: 'Turn off' }).click();
	await expect(settings.getByRole('button', { name: 'Choose…' })).toBeVisible();
	await page.keyboard.press('Escape');
	const writes = (await fakeState(page)).writes.length;
	await addHabit(page, 'Not backed up');
	// (the backup would be written 3 s after the change)
	await page.waitForTimeout(4500);
	expect((await fakeState(page)).writes.length).toBe(writes);
});

test('the settings say where the app keeps its data', async ({ page }) => {
	await openSettings(page, 'Data');
	await expect(page.getByRole('dialog')).toContainText('Data folder (portable)');
	await expect(page.getByRole('dialog')).toContainText('/home/me/Discipline-data');
});

test('a backup is no export: importing the exported file later keeps the changes made since', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	await addHabit(page, 'Exported to the phone');
	await onFake(page, 'fake.dialogPath = arg', '/home/user/Sync/phone.json');
	await fileAction(page, 'Export');
	await expect(page.getByRole('status')).toContainText('Exported.');

	await addHabit(page, 'Only on the desktop');
	await expect.poll(() => backedUp(page), { timeout: 8000 }).toBe(5);
	// the phone's file comes back unchanged
	await fileAction(page, 'Import');
	const dialog = page.getByRole('dialog', { name: 'Import “phone.json”' });
	await expect(dialog).toContainText('Nothing new');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(habitList(page).getByRole('option')).toHaveCount(5);
});

test('closing while a change is still being saved backs it up', async ({ page }) => {
	await importFile(page);
	await chooseBackup(page);
	await page.keyboard.press('n');
	await page.keyboard.type('Saved while closing');
	await page.evaluate(() => {
		(document.querySelector('dialog[open] button[type=submit]') as HTMLButtonElement).click();
		(window as unknown as { fake: Fake }).fake.fire('tauri://close-requested');
	});
	await expect.poll(async () => (await fakeState(page)).destroyed).toBe(true);
	expect(await backedUp(page)).toBe(4);
});

test('a name typed without .json still asks before replacing that file', async ({ page }) => {
	await importFile(page);
	await onFake(page, 'fake.disk["/home/user/Sync/phone.json"] = "keep me"; fake.dialogPath = "/home/user/Sync/phone"; fake.replace = false');
	await fileAction(page, 'Export');
	await expect.poll(async () => (await fakeState(page)).asked).toEqual(['phone.json already exists. Replace it?']);
	expect((await fakeState(page)).disk['/home/user/Sync/phone.json']).toBe('keep me');

	await onFake(page, 'fake.replace = true');
	await fileAction(page, 'Export');
	await expect.poll(() => habitsIn(page, '/home/user/Sync/phone.json')).toBe(3);
});

/** This device's own settings as an older version stored them (localStorage), with keel-settings.json as given; then a restart */
async function restartWith(page: Page, own: Record<string, unknown>, file: string | null, { failRead = false } = {}) {
	await page.evaluate((own) => localStorage.setItem('discipline-settings-v1', JSON.stringify(own)), own);
	await onFake(page, 'fake.keelSettings = arg.file; fake.keelSettingsWrites = []; fake.failKeelSettings = arg.failRead', { file, failRead });
	await page.reload();
	await waitForApp(page);
}
const updatesChoice = async (page: Page) => (await openSettings(page, 'App')).getByRole('radiogroup', { name: 'Updates' });
/** The backup file, in the open settings */
const backupShown = async (page: Page) => {
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await settingsPane(settings, 'Data');
	return settings;
};

test('upgrade: the first start with Keel’s settings writes keel-settings.json from this device’s settings', async ({ page }) => {
	await restartWith(page, { updates: 'ask', backupPath: BACKUP }, null);
	await expect.poll(async () => (await fakeState(page)).keelSettingsWrites.map((t) => JSON.parse(t) as unknown)).toEqual([{ updates: 'ask', backupPath: BACKUP }]);
	await expect((await updatesChoice(page)).getByRole('radio', { name: 'Manual' })).toBeChecked();
	await expect(await backupShown(page)).toContainText(BACKUP_SHOWN);
});

test('keel-settings.json changed while the app was closed (by Keel’s desktop app): its values win', async ({ page }) => {
	await restartWith(page, { updates: 'auto', backupPath: BACKUP }, JSON.stringify({ updates: 'ask', backupPath: null, fromNewerKeel: 1 }));
	await expect((await updatesChoice(page)).getByRole('radio', { name: 'Manual' })).toBeChecked();
	const settings = await backupShown(page);
	await expect(settings.getByRole('button', { name: 'Choose…' })).toBeVisible();
	await expect(settings).not.toContainText('discipline-backup');
	// this device's own settings follow (the mirror a start reads)
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('discipline-settings-v1')!) as unknown)).toMatchObject({ updates: 'ask', backupPath: null });

	// a change here goes into the file, keeping what a newer Keel wrote
	await settingsPane(settings, 'App');
	await settings.getByRole('radiogroup', { name: 'Updates' }).getByText('Automatic').click();
	await expect.poll(async () => JSON.parse((await fakeState(page)).keelSettings!) as unknown).toEqual({ updates: 'auto', backupPath: null, fromNewerKeel: 1 });
});

test('keel-settings.json can’t be read: this device’s own settings apply', async ({ page }) => {
	await restartWith(page, { updates: 'ask', backupPath: BACKUP }, null, { failRead: true });
	await expect((await updatesChoice(page)).getByRole('radio', { name: 'Manual' })).toBeChecked();
	await expect(await backupShown(page)).toContainText(BACKUP_SHOWN);
});

/** The browser storage's keys (idb-keyval's default store) */
const browserKeys = (page: Page) =>
	page.evaluate(async () => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('keyval-store');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const keys = await new Promise<IDBValidKey[]>((resolve) => {
			const request = db.transaction('keyval').objectStore('keyval').getAllKeys();
			request.onsuccess = () => resolve(request.result);
		});
		db.close();
		return keys.map(String);
	});

test('upgrade: the data moves from the browser storage into the data folder’s files once, and stays there', async ({ page }) => {
	// a version before the file store: the data in IndexedDB
	await importFile(page);
	await addHabit(page, 'Before the file store');
	await expect(habitList(page).getByRole('option')).toHaveCount(4);

	await onFake(page, 'fake.fileStore = true');
	await page.reload();
	await waitForApp(page);
	await page.getByRole('button', { name: 'Habits', exact: true }).click();
	await expect(habitList(page).getByRole('option')).toHaveCount(4);
	await expect(habitList(page)).toContainText('Before the file store');
	// copied under the same key; the browser storage keeps its copy, marked as moved
	expect((await fakeState(page)).store!['discipline-workspace-v1']).toContain('Before the file store');
	expect(await browserKeys(page)).toEqual(expect.arrayContaining(['discipline-workspace-v1', 'discipline-workspace-v1:moved-to-files']));

	// changes go into the files, and a restart doesn't copy the browser storage again
	await addHabit(page, 'In the files');
	await expect.poll(async () => (await fakeState(page)).store!['discipline-workspace-v1']).toContain('In the files');
	await page.reload();
	await waitForApp(page);
	await page.getByRole('button', { name: 'Habits', exact: true }).click();
	await expect(habitList(page).getByRole('option')).toHaveCount(5);
	await expect(habitList(page)).toContainText('In the files');
});
