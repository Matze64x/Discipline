/**
 * Syncing two devices with the app's real storage: two browser contexts (each its own IndexedDB,
 * like two devices) whose sync managers are connected through the test runner instead of the
 * network. Uses the dev-only `__disciplineTest` hook (see `App.svelte`).
 */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fileAction, openSettings, waitForApp } from './app';
import { fileURLToPath } from 'node:url';
import { makeProfile } from 'keel/test/playwright';

const FIXTURE = fileURLToPath(new URL('../fixtures/example.json', import.meta.url));

interface Device {
	page: Page;
	id: string;
	kind: 'pc' | 'phone';
}

/** A new install; `profile`: the user makes one, named after the device (default: the PC; a phone only receives) */
async function openDevice(context: BrowserContext, id: string, kind: 'pc' | 'phone', { profile = kind === 'pc' } = {}): Promise<Device> {
	const page = await context.newPage();
	await page.goto('/');
	await waitForApp(page, { profile: false });
	if (profile) {
		await makeProfile(page, id);
		await waitForApp(page);
	}
	await page.getByRole('button', { name: 'Habits', exact: true }).click();
	if (profile) await expect(habitList(page)).toContainText('No habits yet.');
	return { page, id, kind };
}

/** Bridges already set up (they survive reloads) */
const bridged = new WeakSet<Page>();

/** Connects two devices' sync managers; messages go through the test runner (in order). */
async function connect(a: Device, b: Device) {
	const links: [Device, Device][] = [
		[a, b],
		[b, a],
	];
	for (const [from, to] of links) {
		if (bridged.has(from.page)) continue;
		bridged.add(from.page);
		await from.page.exposeBinding(`__sendTo_${to.id}`, async (_source, text: string) => {
			await to.page.evaluate(([peer, text]) => (window as never as { __receive: Record<string, (t: string) => void> }).__receive[peer]!(text), [from.id, text] as const);
		});
	}
	// a mailbox per connection first: messages arriving before the session is attached wait there
	for (const [self, peer] of links) {
		await self.page.evaluate((peer) => {
			const w = window as never as { __receive?: Record<string, (t: string) => void>; __inbox?: Record<string, string[]> };
			const inbox: string[] = ((w.__inbox ??= {})[peer] = []);
			(w.__receive ??= {})[peer] = (text) => void inbox.push(text);
		}, peer.id);
	}
	for (const [self, peer] of links) {
		await self.page.evaluate(
			({ self, peer }) => {
				const w = window as never as {
					__disciplineTest: { workspace: unknown; format: unknown; names: unknown; SyncManager: new (...args: unknown[]) => { attach(c: unknown, phone: boolean): { receive(t: string): void; closed(): void } }; notices: { info(t: string): void } };
					__receive?: Record<string, (t: string) => void>;
					__inbox?: Record<string, string[]>;
					__managers?: unknown[];
				} & Record<string, (t: string) => Promise<void>>;
				const { workspace, format, names, SyncManager, notices } = w.__disciplineTest;
				const report = (r: { peer: { name: string } }) => notices.info(`Synced with ${r.peer.name}.`);
				const manager = new SyncManager({ workspace, format, names, report }, () => ({ id: self.id, name: self.id, kind: self.kind }));
				// messages are passed on one after the other, in order
				let chain = Promise.resolve();
				const connection = {
					peerId: peer.id,
					send: (text: string) => void (chain = chain.then(() => w[`__sendTo_${peer.id}`]!(text))),
					close: () => undefined,
				};
				(w.__managers ??= []).push(manager);
				const handlers = manager.attach(connection, peer.kind === 'phone');
				(w.__receive ??= {})[peer.id] = handlers.receive;
				for (const text of w.__inbox![peer.id]!.splice(0)) handlers.receive(text);
			},
			{ self: { id: self.id, kind: self.kind }, peer: { id: peer.id, kind: peer.kind } },
		);
	}
}

async function importFixture(page: Page) {
	const chooser = page.waitForEvent('filechooser');
	await fileAction(page, 'Import');
	await (await chooser).setFiles(FIXTURE);
	await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click();
	await expect(habits(page)).toHaveCount(3);
}

async function addHabit(page: Page, name: string) {
	await page.keyboard.press('n');
	await page.keyboard.type(name);
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog')).toBeHidden();
}

const habitList = (page: Page) => page.getByRole('listbox', { name: 'Habits', exact: true });
const habits = (page: Page) => habitList(page).getByRole('option');
const dayRow = (page: Page, name: string) =>
	page.getByRole('listbox', { name: 'Habits of the day' }).getByRole('option').filter({ has: page.locator('.name').getByText(name, { exact: false }).filter({ hasText: new RegExp(`^${name}( \\((not )?done\\))?$`) }) });
const habit = (page: Page, name: string) => habits(page).filter({ has: page.locator('.name').getByText(name, { exact: true }) });

/** The profiles' names, in order ("<name> (shown)" for the shown one) */
const profileNames = (page: Page) =>
	page.evaluate(() =>
		(window as never as { __disciplineTest: { workspace: { profiles: { dataset: { name: string } | null; current?: boolean }[] } } }).__disciplineTest.workspace.profiles.map((p) => `${p.dataset?.name ?? '?'}${p.current ? ' (shown)' : ''}`),
	);

/** What the last sync manager found unrelated about a peer (both data sets), or null */
const unrelated = (page: Page, peer: string) =>
	page.evaluate((peer) => (window as never as { __managers: { unrelated: Record<string, unknown> }[] }).__managers.at(-1)!.unrelated[peer] ?? null, peer);
/** The workspace's data set */
const dataset = (page: Page) => page.evaluate(() => (window as never as { __disciplineTest: { workspace: { dataset: unknown } } }).__disciplineTest.workspace.dataset);

/** The stored workspace value (idb-keyval's default store); `change` then changes it */
const stored = (page: Page, change?: 'drop dataset') =>
	page.evaluate(async (change) => {
		const db = await new Promise<IDBDatabase>((resolve, reject) => {
			const request = indexedDB.open('keyval-store');
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => reject(request.error);
		});
		const transaction = db.transaction('keyval', 'readwrite');
		const store = transaction.objectStore('keyval');
		const value = await new Promise<Record<string, unknown>>((resolve) => {
			const request = store.get('discipline-workspace-v1');
			request.onsuccess = () => resolve(request.result as Record<string, unknown>);
		});
		// (as it was: before the change)
		const before = { ...value };
		if (change === 'drop dataset') {
			delete value['dataset'];
			store.put(value, 'discipline-workspace-v1');
		}
		await new Promise((resolve) => (transaction.oncomplete = resolve));
		db.close();
		return before;
	}, change);

test('two devices sync additions, edits and deletions both ways, and keep their base across restarts', async ({ browser }) => {
	const pcContext = await browser.newContext();
	const phoneContext = await browser.newContext();
	const pc = await openDevice(pcContext, 'pc-1', 'pc');
	const phone = await openDevice(phoneContext, 'phone-1', 'phone', { profile: true });

	await importFixture(pc.page);
	await addHabit(phone.page, 'Added on the phone');
	await connect(pc, phone);

	// both have data and never synced: nothing is merged, each gets the other's data as a profile of
	// its own (named after the device it came from), and keeps showing its own
	await expect.poll(() => profileNames(pc.page)).toEqual(['pc-1 (shown)', 'phone-1']);
	await expect.poll(() => profileNames(phone.page)).toEqual(['phone-1 (shown)', 'pc-1']);
	await expect(habits(pc.page)).toHaveCount(3);
	await expect(habits(phone.page)).toHaveCount(1);
	expect(await unrelated(pc.page, 'phone-1')).toBe(null);

	// the user merges the phone's profile into the PC's (Settings → Data, on the phone): one profile
	// with everything on both sides
	const data = await openSettings(phone.page, 'Data');
	await data.getByRole('button', { name: 'Merge phone-1 into…' }).click();
	await phone.page.getByRole('dialog', { name: 'Merge “phone-1” into…' }).getByRole('button', { name: 'pc-1' }).click();
	await expect(data.getByRole('list', { name: 'Profiles' })).toHaveCount(0);
	await phone.page.keyboard.press('Escape');
	await expect(habits(phone.page)).toHaveCount(4);
	await expect(habits(pc.page)).toHaveCount(4);
	await expect.poll(() => profileNames(pc.page)).toEqual(['pc-1 (shown)']);
	expect(await profileNames(phone.page)).toEqual(['pc-1 (shown)']);
	expect(await dataset(phone.page)).toEqual(await dataset(pc.page));

	// a check-off on the phone reaches the PC
	await phone.page.getByRole('button', { name: 'Today', exact: true }).click();
	await dayRow(phone.page, 'Added on the phone').locator('.mark').click();
	await pc.page.getByRole('button', { name: 'Today', exact: true }).click();
	await expect(dayRow(pc.page, 'Added on the phone')).toContainText('(done)');
	for (const page of [phone.page, pc.page]) await page.getByRole('button', { name: 'Habits', exact: true }).click();

	// the week start is shared: changed on the phone, the PC counts weeks alike
	const phoneSettings = await openSettings(phone.page, 'Days');
	await phoneSettings.getByLabel('Week starts on').selectOption('Sunday');
	await phone.page.keyboard.press('Escape');
	await expect((await openSettings(pc.page, 'Days')).getByLabel('Week starts on')).toHaveValue('7');
	await pc.page.keyboard.press('Escape');

	// an edit on the phone reaches the PC
	await habit(phone.page, 'Added on the phone').click();
	await phone.page.getByRole('dialog').getByLabel('Name').fill('Renamed on the phone');
	await phone.page.keyboard.press('Enter');
	await expect(habit(pc.page, 'Renamed on the phone')).toBeVisible();

	// a deletion on the PC reaches the phone
	await habit(pc.page, 'Run').click();
	await pc.page.getByRole('dialog', { name: 'Edit habit' }).getByRole('button', { name: 'Delete' }).click();
	await expect(habits(pc.page)).toHaveCount(3);
	await expect(habits(phone.page)).toHaveCount(3);
	await expect(habit(phone.page, 'Run')).toHaveCount(0);

	// after a restart (offline meanwhile), a deletion on the phone still carries over: the base was stored
	await phone.page.reload();
	await pc.page.reload();
	for (const page of [phone.page, pc.page]) await page.getByRole('button', { name: 'Habits', exact: true }).click();
	await expect(habits(phone.page)).toHaveCount(3);
	await habit(phone.page, 'Read').click();
	await phone.page.getByRole('dialog', { name: 'Edit habit' }).getByRole('button', { name: 'Delete' }).click();
	await expect(habits(phone.page)).toHaveCount(2);
	await addHabit(pc.page, 'Added on the PC while apart');
	await connect(pc, phone);
	await expect(habits(pc.page)).toHaveCount(3);
	await expect(habits(phone.page)).toHaveCount(3);
	await expect(habit(phone.page, 'Added on the PC while apart')).toBeVisible();
	await expect(habit(pc.page, 'Read')).toHaveCount(0);

	await pcContext.close();
	await phoneContext.close();
});

test('deleting the only profile on one device deletes it on the other too, and both start over', async ({ browser }) => {
	const pcContext = await browser.newContext();
	const phoneContext = await browser.newContext();
	const pc = await openDevice(pcContext, 'pc-1', 'pc');
	const phone = await openDevice(phoneContext, 'phone-1', 'phone');
	await importFixture(pc.page);
	await connect(pc, phone);
	await expect(habits(phone.page)).toHaveCount(3);

	// apart (restarted), the phone deletes its only profile (the PC's, which it got): it has none now, and the deletion is remembered
	await phone.page.reload();
	await pc.page.reload();
	for (const page of [phone.page, pc.page]) await page.getByRole('button', { name: 'Habits', exact: true }).click();
	await expect(habits(phone.page)).toHaveCount(3);
	const settings = await openSettings(phone.page, 'Data');
	await settings.getByRole('button', { name: 'Delete…' }).click();
	await phone.page.getByRole('dialog', { name: 'Delete “pc-1”?' }).getByRole('button', { name: 'Delete', exact: true }).click();
	await phone.page.keyboard.press('Escape');
	const prompt = (page: Page) => page.getByRole('region', { name: 'New profile' });
	await expect(prompt(phone.page)).toBeVisible();

	// the next sync deletes it on the PC too (it doesn't come back from there): neither has one
	await connect(pc, phone);
	await expect(prompt(pc.page)).toBeVisible();
	await expect(prompt(phone.page)).toBeVisible();
	// a new one made on the PC goes on syncing to the phone
	await makeProfile(pc.page, 'Starting over');
	await pc.page.getByRole('button', { name: 'Habits', exact: true }).click();
	await addHabit(pc.page, 'Started over');
	await expect(habits(phone.page)).toHaveCount(1);
	expect(await profileNames(phone.page)).toEqual(['Starting over (shown)']);

	await pcContext.close();
	await phoneContext.close();
});

test('one side without data joins the other’s data set without asking', async ({ browser }) => {
	const pcContext = await browser.newContext();
	const phoneContext = await browser.newContext();
	const pc = await openDevice(pcContext, 'pc-1', 'pc');
	const phone = await openDevice(phoneContext, 'phone-1', 'phone');
	await importFixture(pc.page);
	await connect(pc, phone);
	await expect(habits(phone.page)).toHaveCount(3);
	expect(await dataset(pc.page)).toMatchObject({ name: 'pc-1' });
	expect(await dataset(phone.page)).toEqual(await dataset(pc.page));
	expect(await unrelated(phone.page, 'pc-1')).toBe(null);

	await pcContext.close();
	await phoneContext.close();
});

test('upgrade: data stored without a data set loads; devices that synced before keep syncing without asking', async ({ browser }) => {
	const pcContext = await browser.newContext();
	const phoneContext = await browser.newContext();
	const pc = await openDevice(pcContext, 'pc-1', 'pc');
	const phone = await openDevice(phoneContext, 'phone-1', 'phone');
	await importFixture(pc.page);
	await connect(pc, phone);
	await expect(habits(phone.page)).toHaveCount(3);

	// both as stored by the version before data sets: synced (a base each), no `dataset`
	for (const page of [pc.page, phone.page]) {
		expect(await stored(page, 'drop dataset')).toHaveProperty('dataset');
		await page.reload();
		await waitForApp(page);
		await page.getByRole('button', { name: 'Habits', exact: true }).click();
		await expect(habits(page)).toHaveCount(3);
		expect(await dataset(page)).toBe(null);
		expect(await stored(page)).not.toHaveProperty('dataset');
	}

	// both changed apart, then updated: they sync as before, and now share one data set
	await addHabit(pc.page, 'Added on the PC');
	await addHabit(phone.page, 'Added on the phone');
	await connect(pc, phone);
	await expect(habits(pc.page)).toHaveCount(5);
	await expect(habits(phone.page)).toHaveCount(5);
	expect(await unrelated(pc.page, 'phone-1')).toBe(null);
	expect(await unrelated(phone.page, 'pc-1')).toBe(null);
	await expect.poll(() => dataset(phone.page)).toEqual(await dataset(pc.page));
	expect(await dataset(pc.page)).not.toBe(null);
	expect(await stored(pc.page)).toMatchObject({ dataset: await dataset(pc.page) });

	await pcContext.close();
	await phoneContext.close();
});
