import { expect, test, type Page } from '@playwright/test';
import { fileAction, openSettings, undoImportButton, waitForApp } from './app';
import { runnerImport } from 'vite';

// (keel/sync is TypeScript in node_modules: Node loads it only through Vite)
const { hashText } = (await runnerImport<typeof import('keel/sync/core')>('keel/sync/core')).module;
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A file given by content (Playwright's own type isn't exported) */
type FilePayload = { name: string; mimeType: string; buffer: Buffer };
const FIXTURE = fileURLToPath(new URL('../fixtures/example.json', import.meta.url));
const fixtureText = () => readFileSync(FIXTURE, 'utf8');

/** An export's text split into Keel's profile block (Keel 94cfea1: first in the object, on its own line) and the rest */
function splitExport(text: string): { profile: { id: string; name: string; renamedAt: number } | null; rest: string } {
	const block = /^\{\n\t"profile": (\{[^\n]*\}),\n/.exec(text);
	return block ? { profile: JSON.parse(block[1]!) as { id: string; name: string; renamedAt: number }, rest: `{\n${text.slice(block[0].length)}` } : { profile: null, rest: text };
}

async function importFile(page: Page, path: string | FilePayload) {
	// shortcuts and buttons work only once the data is loaded
	await waitForApp(page);
	const chooser = page.waitForEvent('filechooser');
	await fileAction(page, 'Import');
	await (await chooser).setFiles(path);
}

// Data is always in a profile (Keel 3141f9a): a new install asks for one; the header and Settings
// stay, so the user can also sync with a device that has one
test('a new install asks for a profile first', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page, { profile: false });
	const prompt = page.getByRole('region', { name: 'New profile' });
	await expect(prompt).toBeVisible();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' })).toHaveCount(0);
	await expect(prompt.getByRole('button', { name: 'Make' })).toBeDisabled();
	const settings = await openSettings(page, 'Data');
	// (importing a backup brings its profile back: Keel 94cfea1)
	await expect(settings.getByRole('button', { name: 'Import' })).toBeEnabled();
	await expect(settings.getByRole('button', { name: 'Export' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();

	await prompt.getByRole('textbox', { name: 'Name' }).fill('Personal');
	await prompt.getByRole('button', { name: 'Make' }).click();
	await expect(noHabits(page)).toBeVisible();
	await expect(prompt).toHaveCount(0);
	await expect((await openSettings(page, 'Data')).getByLabel('Profile', { exact: true })).toHaveValue('Personal');
});

test('import, persist, export and undo', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page);
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();

	await importFile(page, FIXTURE);
	const dialog = page.getByRole('dialog', { name: 'Import “example.json”' });
	await expect(dialog).toContainText('Habits: 3 added');
	await expect(dialog).toContainText('Entries: 5 added');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();

	// the working copy survives a reload
	await page.reload();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();

	// importing the same file again changes nothing
	await importFile(page, FIXTURE);
	await expect(dialog).toContainText('Nothing new');
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toBeHidden();

	// export gives back exactly the imported file, under its name (kept across the reload)
	if (!test.info().project.use.hasTouch) {
		const download = page.waitForEvent('download');
		await fileAction(page, 'Export');
		const file = await download;
		expect(file.suggestedFilename()).toBe('example.json');
		// (with the profile it came from first: the rest is the file as it was)
		const exported = splitExport(readFileSync(await file.path(), 'utf8'));
		expect(exported.profile?.name).toBe('Mine');
		expect(exported.rest).toBe(fixtureText());
	}

	// the banner after the import: undo restores the empty state, also after a reload
	await expect(page.getByRole('status').filter({ hasText: 'Imported.' })).toBeVisible();
	await undoImportButton(page).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
	await page.reload();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
	// the file's name went with it: an export suggests the default name again
	if (!test.info().project.use.hasTouch) {
		const download = page.waitForEvent('download');
		await fileAction(page, 'Export');
		expect((await download).suggestedFilename()).toBe('discipline.json');
	}
	await page.keyboard.press('Escape');
	await expect(undoImportButton(page)).toBeHidden();
});

test('dismissing the import banner keeps the import, also after a reload', async ({ page }) => {
	await page.goto('/');
	await importFile(page, FIXTURE);
	await page.getByRole('dialog', { name: 'Import “example.json”' }).getByRole('button', { name: 'Import' }).click();
	const banner = page.getByRole('status').filter({ hasText: 'Imported.' });
	await expect(undoImportButton(page)).toBeVisible();
	// (not in Settings any more: the banner waits behind it, and is there again when it closes)
	const settings = await openSettings(page);
	await expect(settings.getByRole('button', { name: 'Undo import' })).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();
	await expect(undoImportButton(page)).toBeVisible();
	await banner.getByRole('button', { name: 'Dismiss' }).click();
	await expect(undoImportButton(page)).toBeHidden();
	await page.reload();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
	await page.waitForTimeout(500);
	await expect(undoImportButton(page)).toBeHidden();
});

test('on touch screens, export hands the file to the share sheet', async ({ page }) => {
	await page.addInitScript(() => {
		const original = window.matchMedia.bind(window);
		window.matchMedia = (query: string) => (query === '(pointer: coarse)' ? ({ matches: true } as MediaQueryList) : original(query));
		Object.assign(navigator, {
			canShare: () => true,
			share: async ({ files }: { files: File[] }) => {
				const file = files[0]!;
				(window as unknown as { shared: unknown }).shared = { name: file.name, text: await file.text() };
			},
		});
	});
	await page.goto('/');
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await fileAction(page, 'Export');
	await expect(page.getByRole('status').filter({ hasText: 'Exported' })).toBeVisible();
	const shared = await page.evaluate(() => (window as unknown as { shared: { name: string; text: string } }).shared);
	expect(shared.name).toBe('example.json');
	expect(splitExport(shared.text)).toMatchObject({ profile: { name: 'Mine' }, rest: fixtureText() });
});

test('if saving fails, nothing changes and the error is shown', async ({ page }) => {
	// (a profile first: making it saves too)
	await page.goto('/');
	await waitForApp(page);
	await page.addInitScript(() => {
		IDBObjectStore.prototype.put = () => {
			throw new DOMException('The disk is full', 'QuotaExceededError');
		};
	});
	await page.reload();
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('alert').filter({ hasText: 'Something went wrong' })).toContainText('The disk is full');
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
	await expect(undoImportButton(page)).toBeHidden();
});

test('a broken file is refused with the reason', async ({ page }, testInfo) => {
	await page.goto('/');
	const broken = testInfo.outputPath('broken.json');
	writeFileSync(broken, fixtureText().replace('"value": 42.5', '"value": -1'));
	await importFile(page, broken);
	const dialog = page.getByRole('dialog');
	await expect(dialog).toContainText("can't be imported");
	await expect(dialog).toContainText('entries[2].value');
	await dialog.getByRole('button', { name: 'OK' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
});

test('another tab sees the import', async ({ page, context }) => {
	await page.goto('/');
	await waitForApp(page);
	const other = await context.newPage();
	await other.goto('/');
	await waitForApp(other);
	await expect(other.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(other.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
});

/** The fixture as a profile's backup file (Keel 51ff5f3: "<backup path> (<first 12 hex of its data set id>).json") */
const backupNamed = (id: string): FilePayload => ({ name: `discipline-backup (${id.slice(0, 12)}).json`, mimeType: 'application/json', buffer: Buffer.from(fixtureText()) });
const profiles = (page: Page) =>
	page.evaluate(() =>
		(window as never as { __disciplineTest: { workspace: { profiles: { dataset: { id: string; name: string } | null; current?: boolean }[] } } }).__disciplineTest.workspace.profiles.map((p) => ({ name: p.dataset?.name ?? '?', id: p.dataset?.id ?? '', shown: !!p.current })),
	);

test('a profile’s backup file goes into its profile, or into a new one if it isn’t here', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page);
	const run = page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' });

	// a profile that isn't here (e.g. deleted): a new one, shown
	await importFile(page, backupNamed('0123456789ab'));
	let dialog = page.getByRole('dialog', { name: 'Import “discipline-backup (0123456789ab).json”' });
	await expect(dialog).toContainText('Into a new profile “Imported”');
	await expect(dialog).toContainText('Habits: 3 added');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(run).toBeVisible();
	expect((await profiles(page)).map((p) => `${p.name}${p.shown ? ' (shown)' : ''}`).sort()).toEqual(['Imported (shown)', 'Mine']);
	const id = (await profiles(page)).find((p) => p.name === 'Imported')!.id;

	// the shown profile's own file: as any other file
	await importFile(page, backupNamed(id));
	dialog = page.getByRole('dialog', { name: `Import “discipline-backup (${id.slice(0, 12)}).json”` });
	await expect(dialog).toContainText('Merge into “Imported”');
	await expect(dialog).toContainText('Nothing new in this file.');
	await dialog.getByRole('button', { name: 'Cancel' }).click();

	// another profile's file: planned against that profile, which is shown when imported
	const settings = await openSettings(page, 'Data');
	await settings.getByRole('button', { name: 'Show Mine' }).click();
	await expect.poll(async () => (await profiles(page)).find((p) => p.shown)?.name).toBe('Mine');
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();
	await expect(noHabits(page)).toBeVisible();
	await importFile(page, backupNamed(id));
	await expect(dialog).toContainText('Merge into “Imported”');
	await expect(dialog).toContainText('Nothing new in this file.');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(run).toBeVisible();
	expect((await profiles(page)).find((p) => p.shown)?.name).toBe('Imported');
});

test('a file in the old form (no profile in it) on a new install: a new profile “Imported”', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page, { profile: false });
	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('region', { name: 'New profile' }).getByRole('button', { name: 'import a backup' }).click();
	await (await chooser).setFiles(FIXTURE);
	const dialog = page.getByRole('dialog', { name: 'Import “example.json”' });
	await expect(dialog).toContainText('Into a new profile “Imported”');
	await expect(dialog).toContainText('Habits: 3 added');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
	expect(await profiles(page)).toMatchObject([{ name: 'Imported', shown: true }]);
});

/** Exports the shown profile (a download: not on touch screens) and returns the file's path */
async function exportFile(page: Page) {
	const download = page.waitForEvent('download');
	await fileAction(page, 'Export');
	const path = `${test.info().outputPath('export.json')}`;
	await (await download).saveAs(path);
	return path;
}

test('an export brings its profile back by name after it was deleted', async ({ page }) => {
	test.skip(!!test.info().project.use.hasTouch, 'downloads: Firefox');
	await page.goto('/');
	await importFile(page, FIXTURE);
	await page.getByRole('dialog', { name: 'Import “example.json”' }).getByRole('button', { name: 'Import' }).click();
	const exported = await exportFile(page);

	await (await openSettings(page, 'Data')).getByRole('button', { name: 'Delete…' }).click();
	await page.getByRole('dialog', { name: 'Delete “Mine”?' }).getByRole('button', { name: 'Delete', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('region', { name: 'New profile' })).toBeVisible();

	const chooser = page.waitForEvent('filechooser');
	await page.getByRole('region', { name: 'New profile' }).getByRole('button', { name: 'import a backup' }).click();
	await (await chooser).setFiles(exported);
	const dialog = page.getByRole('dialog', { name: 'Import “export.json”' });
	await expect(dialog).toContainText('Into a new profile “Mine”');
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
	// (by name: a deleted data set comes back with a new id, Keel 94cfea1)
	expect(await profiles(page)).toMatchObject([{ name: 'Mine', shown: true }]);
});

test('importing an export of a profile renamed since: the name to keep can be chosen', async ({ page }) => {
	test.skip(!!test.info().project.use.hasTouch, 'downloads: Firefox');
	await page.goto('/');
	await importFile(page, FIXTURE);
	await page.getByRole('dialog', { name: 'Import “example.json”' }).getByRole('button', { name: 'Import' }).click();
	const exported = await exportFile(page);
	const data = await openSettings(page, 'Data');
	await data.getByLabel('Profile', { exact: true }).fill('Work');
	await data.getByRole('button', { name: 'Rename' }).click();
	await expect(data.getByRole('button', { name: 'Rename' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(data).toBeHidden();

	// the name here is kept unless the file's is chosen
	await importFile(page, exported);
	const dialog = page.getByRole('dialog', { name: 'Import “export.json”' });
	await expect(dialog).toContainText('Merge into “Work”');
	await expect(dialog).toContainText('Nothing new in this file.');
	const names = dialog.getByRole('radiogroup', { name: 'Profile name' });
	await expect(names.getByRole('radio', { name: 'Work' })).toBeChecked();
	await names.getByText('Mine', { exact: true }).click();
	await dialog.getByRole('button', { name: 'Import' }).click();
	await expect(dialog).toBeHidden();
	await expect.poll(async () => (await profiles(page)).map((p) => p.name)).toEqual(['Mine']);
});

const noHabits = (page: Page) => page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.');

test('deleting the last profile: asks first, no undo; then the app asks for a new one', async ({ page }) => {
	await page.goto('/');
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();

	// canceled: nothing happens
	await expect(undoImportButton(page)).toBeVisible();
	const settings = await openSettings(page, 'Data');
	// (Clear data… is only for data that can't be read: anything else is a profile)
	await expect(settings.getByRole('button', { name: 'Clear data…' })).toHaveCount(0);
	await settings.getByRole('button', { name: 'Delete…' }).click();
	const confirm = page.getByRole('dialog', { name: 'Delete “Mine”?' });
	await expect(confirm).toContainText('Deletes it on this device and on every device it syncs with.');
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(confirm).toBeHidden();
	await expect(settings).toBeVisible();

	await settings.getByRole('button', { name: 'Delete…' }).click();
	await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(confirm).toBeHidden();
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();
	// no profile now: the app asks for one (also after a restart), and nothing can be undone
	const prompt = page.getByRole('region', { name: 'New profile' });
	await expect(prompt).toBeVisible();
	await page.keyboard.press('Control+z');
	await page.waitForTimeout(500);
	await expect(prompt).toBeVisible();
	await expect(undoImportButton(page)).toBeHidden();
	await page.reload();
	await expect(prompt).toBeVisible();
	// a new one starts empty
	await waitForApp(page);
	await expect(noHabits(page)).toBeVisible();
});

/** Stores a working copy directly, as if an earlier (or later) version of the app had saved it */
async function storeWorking(page: Page, working: string) {
	await page.evaluate(async (working) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('keyval-store');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const transaction = db.transaction('keyval', 'readwrite');
		transaction.objectStore('keyval').put({ current: { working, fileName: null }, beforeImport: null, revision: 5 }, 'discipline-workspace-v1');
		await new Promise((resolve) => (transaction.oncomplete = resolve));
		db.close();
	}, working);
}

test("data from a newer version: update the app, clearing isn't offered", async ({ page }) => {
	await page.goto('/');
	await waitForApp(page, { profile: false });
	await storeWorking(page, fixtureText().replace('"version": 3', '"version": 9'));
	await page.reload();
	await expect(page.getByRole('alert')).toContainText('newer version of Discipline');
	await expect(page.getByRole('alert')).not.toContainText('clear it');
	const settings = await openSettings(page, 'Data');
	await expect(settings.getByRole('button', { name: 'Clear data…' })).toHaveCount(0);
	await expect(settings.getByRole('button', { name: 'Delete…' })).toBeDisabled();
});

test('stored data the app can no longer read (an old format) can be cleared to start over', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page, { profile: false });
	await storeWorking(page, fixtureText().replace('"version": 3', '"version": 0'));
	await page.reload();
	await expect(page.getByRole('alert')).toContainText("Your data can't be loaded");
	await expect(page.getByRole('alert')).toContainText('To start over, clear it in Settings.');

	const settings = await openSettings(page, 'Data');
	await expect(settings.getByRole('button', { name: 'Import' })).toBeDisabled();
	await settings.getByRole('button', { name: 'Clear data…' }).click();
	// (the app reloads after clearing unreadable data: wait for that, not inside the checks' timeout)
	const reloaded = page.waitForEvent('load');
	await page.getByRole('dialog', { name: 'Clear data?' }).getByRole('button', { name: 'Clear data' }).click();
	await reloaded;
	// (nothing to keep: no profile now, the app asks for one)
	await expect(page.getByRole('region', { name: 'New profile' })).toBeVisible();
	await expect(page.getByRole('alert')).toHaveCount(0);
	// and it works again
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
});

/** The browser storage's keys and values (idb-keyval's default store), or puts `values` in first */
function keyval(page: Page, values: Record<string, unknown> = {}) {
	return page.evaluate(async (values) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('keyval-store');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const transaction = db.transaction('keyval', 'readwrite');
		const store = transaction.objectStore('keyval');
		for (const [key, value] of Object.entries(values)) store.put(value, key);
		const all: Record<string, unknown> = {};
		await new Promise<void>((resolve) => {
			const cursor = store.openCursor();
			cursor.onsuccess = () => {
				if (!cursor.result) return resolve();
				all[String(cursor.result.key)] = cursor.result.value;
				cursor.result.continue();
			};
		});
		// (written for sure before the page reloads)
		await new Promise((resolve) => (transaction.oncomplete = resolve));
		db.close();
		return all;
	}, values);
}

// The keys are on the users' devices, written by every earlier version: a typo in the app's storage
// options would lose (or not clear) them
test('the stored data loads from its literal keys, and deleting the last profile removes only Discipline’s keys', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page, { profile: false });
	const working = fixtureText();
	const before = working.replace('"name": "Run"', '"name": "Jog"');
	expect(before).not.toBe(working);
	const base = { text: working, hash: hashText(working), previous: null };
	await keyval(page, {
		'discipline-workspace-v1': { current: { working, fileName: 'old.json' }, beforeImport: { working: before, fileName: null }, revision: 7 },
		'discipline-base-v1:1234': base,
		// another app on the same origin
		'cashguard-base-v1:1234': base,
	});
	await page.reload();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
	await expect(undoImportButton(page)).toBeVisible();
	// the stored file name is read too: an export suggests it
	if (!test.info().project.use.hasTouch) {
		const download = page.waitForEvent('download');
		await fileAction(page, 'Export');
		expect((await download).suggestedFilename()).toBe('old.json');
	}
	const settings = await openSettings(page, 'Data');
	// the base is read (via the dev-only hook, see App.svelte): sync without it would bring back what other devices deleted
	const readBase = await page.evaluate(() => {
		const { workspace } = (window as unknown as { __disciplineTest: { workspace: { transact(peer: string, change: (w: unknown, b: { hash: string } | null) => unknown): Promise<string | null> } } }).__disciplineTest;
		return workspace.transact('1234', (working, base) => ({ working, base, value: base?.hash ?? null }));
	});
	expect(readBase).toBe(base.hash);

	await settings.getByRole('button', { name: 'Delete…' }).click();
	await page.getByRole('dialog', { name: 'Delete this profile?' }).getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('region', { name: 'New profile' })).toBeVisible();
	const stored = await keyval(page);
	// (its keys are gone; the profiles' index remembers there's none)
	expect(stored).not.toHaveProperty(['discipline-workspace-v1']);
	expect(stored['discipline-workspace-v1@profiles']).toMatchObject({ profiles: [] });
	expect(stored).not.toHaveProperty(['discipline-base-v1:1234']);
	expect(stored).toHaveProperty(['cashguard-base-v1:1234']);
});

// The same for sync (keel/sync, with Discipline's names): the phone's id and pairings, and when
// each device last synced; a typo in the names would lose the pairings
test('the phone’s pairings and last syncs load from their literal keys', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page);
	const pcId = '00000000000000aa';
	const pairing = { pcId, name: 'Seeded PC', token: 'b'.repeat(64), pairedAt: Date.now() - 86_400_000, ip: '192.168.1.20', port: 47680, ufrag: 'ufrag', pass: 'pass', fingerprint: 'c'.repeat(64) };
	await keyval(page, { 'discipline-sync-v1': { device: { id: '0123456789abcdef', name: 'Seeded phone' }, pairings: [pairing] } });
	await page.evaluate((pcId) => localStorage.setItem('discipline-last-synced-v1', JSON.stringify({ [pcId]: Date.now() - 3 * 3_600_000 })), pcId);
	await page.reload();
	await waitForApp(page);
	const settings = await openSettings(page, 'Sync');
	await expect(settings.getByText('Seeded PC')).toBeVisible();
	await expect(settings).toContainText('synced 3 h ago');
	await expect(settings.getByLabel('Name', { exact: true })).toHaveValue('Seeded phone');
	// a pairing stored before Keel e1e70b7 has only ip and port: they become its one address
	await settings.getByRole('button', { name: 'Details' }).click();
	const details = settings.getByRole('group', { name: 'Details of Seeded PC' });
	await expect(details.getByLabel('Address 1')).toHaveValue('192.168.1.20');
	await expect(details.getByLabel('Address 2')).toHaveCount(0);
	await expect(details).toContainText('Never used');
});
