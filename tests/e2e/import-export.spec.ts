import { expect, test, type Page } from '@playwright/test';
import { fileAction, openSettings, undoImportButton, waitForApp } from './app';
import { runnerImport } from 'vite';

// (keel/sync is TypeScript in node_modules: Node loads it only through Vite)
const { hashText } = (await runnerImport<typeof import('keel/sync/core')>('keel/sync/core')).module;
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FIXTURE = fileURLToPath(new URL('../fixtures/example.json', import.meta.url));
const fixtureText = () => readFileSync(FIXTURE, 'utf8');

async function importFile(page: Page, path: string) {
	// shortcuts and buttons work only once the data is loaded
	await waitForApp(page);
	const chooser = page.waitForEvent('filechooser');
	await fileAction(page, 'Import');
	await (await chooser).setFiles(path);
}

test('import, persist, export and undo', async ({ page }) => {
	await page.goto('/');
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
		expect(readFileSync(await file.path(), 'utf8')).toBe(fixtureText());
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
	expect(shared).toEqual({ name: 'example.json', text: fixtureText() });
});

test('if saving fails, nothing changes and the error is shown', async ({ page }) => {
	await page.addInitScript(() => {
		IDBObjectStore.prototype.put = () => {
			throw new DOMException('The disk is full', 'QuotaExceededError');
		};
	});
	await page.goto('/');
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
	const other = await context.newPage();
	await other.goto('/');
	await expect(other.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(other.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();
});

const noHabits = (page: Page) => page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.');

test('clear data: asks first, deletes the habits here, with no undo; not while syncing; the preferences stay', async ({ page }) => {
	await page.goto('/');
	// (a preference first: the import right before clearing can still be undone)
	let settings = await openSettings(page, 'Days');
	await settings.getByLabel('Week starts on').selectOption('Sunday');
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();
	await importFile(page, FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ hasText: 'Run' })).toBeVisible();

	// canceled: nothing happens
	await expect(undoImportButton(page)).toBeVisible();
	settings = await openSettings(page, 'Data');
	await settings.getByRole('button', { name: 'Clear data…' }).click();
	const confirm = page.getByRole('dialog', { name: 'Clear data?' });
	await confirm.getByRole('button', { name: 'Cancel' }).click();
	await expect(confirm).toBeHidden();
	await expect(settings).toBeVisible();

	// not while sync is on
	await page.getByRole('switch', { name: 'Sync' }).evaluate((s: HTMLInputElement) => s.click());
	await expect(settings.getByRole('button', { name: 'Clear data…' })).toBeDisabled();
	await expect(settings).toContainText('To clear the data, turn off sync first.');
	await page.getByRole('switch', { name: 'Sync' }).evaluate((s: HTMLInputElement) => s.click());

	await settings.getByRole('button', { name: 'Clear data…' }).click();
	await confirm.getByRole('button', { name: 'Clear data' }).click();
	await expect(settings).toBeHidden();
	await expect(page.getByRole('status')).toContainText('Cleared the data on this device.');
	await expect(noHabits(page)).toBeVisible();
	// no undo (neither of the clearing nor of the import before it), and it stays cleared after a
	// restart; the week start is kept
	await page.keyboard.press('Control+z');
	await page.waitForTimeout(500);
	await expect(noHabits(page)).toBeVisible();
	await expect(undoImportButton(page)).toBeHidden();
	await page.reload();
	await expect(noHabits(page)).toBeVisible();
	settings = await openSettings(page, 'Days');
	await expect(settings.getByLabel('Week starts on')).toHaveValue('7');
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
	await expect(noHabits(page)).toBeVisible();
	await storeWorking(page, fixtureText().replace('"version": 3', '"version": 9'));
	await page.reload();
	await expect(page.getByRole('alert')).toContainText('newer version of Discipline');
	await expect(page.getByRole('alert')).not.toContainText('clear it');
	const settings = await openSettings(page, 'Data');
	await expect(settings.getByRole('button', { name: 'Clear data…' })).toBeDisabled();
});

test('stored data the app can no longer read (an old format) can be cleared to start over', async ({ page }) => {
	await page.goto('/');
	await expect(noHabits(page)).toBeVisible();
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
	await expect(noHabits(page)).toBeVisible();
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
test('the stored data loads from its literal keys, and clearing forgets only Discipline’s bases', async ({ page }) => {
	await page.goto('/');
	await expect(noHabits(page)).toBeVisible();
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

	await settings.getByRole('button', { name: 'Clear data…' }).click();
	await page.getByRole('dialog', { name: 'Clear data?' }).getByRole('button', { name: 'Clear data' }).click();
	await expect(noHabits(page)).toBeVisible();
	const stored = await keyval(page);
	expect(stored['discipline-workspace-v1']).toMatchObject({ beforeImport: null, revision: 8 });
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
