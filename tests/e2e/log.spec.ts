/**
 * Keel's diagnostics log in Discipline: "Copy log" in Settings puts the log's text (header + lines) on
 * the clipboard, and the lines are stored under the literal key `discipline-log-v1` (on the user's
 * devices: never change it).
 */
import { expect, test, type Page } from '@playwright/test';
import { openSettings, waitForApp } from './app';

interface TestLog {
	info(area: string, message: string): void;
	flush(): Promise<void>;
}

const logInfo = (page: Page, message: string) => page.evaluate((message) => (window as never as { __disciplineTest: { log: TestLog } }).__disciplineTest.log.info('test', message), message);

async function copyLog(page: Page) {
	const dialog = await openSettings(page, 'App');
	await dialog.getByRole('button', { name: 'Copy log' }).click();
	const notice = page.getByText('Log copied. Paste it into a message.');
	await expect(notice).toBeInViewport();
	// really on screen: not covered by the Settings dialog (a modal sits in the top layer)
	expect(await notice.evaluate((el) => {
		const r = el.getBoundingClientRect();
		const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
		return top !== null && (el.contains(top) || top.contains(el));
	})).toBe(true);
}

test('"Copy log" puts the log on the clipboard', async ({ page }, testInfo) => {
	// (WebKit doesn't let a page read the clipboard: the next test checks what it writes)
	test.skip(testInfo.project.name === 'iphone', 'no clipboard reading in WebKit');
	await page.goto('/');
	await waitForApp(page);
	await logInfo(page, 'On the clipboard');
	await copyLog(page);
	const clipboard = await page.evaluate(() => navigator.clipboard.readText());
	expect(clipboard).toMatch(/^Discipline log, copied /);
	expect(clipboard).toContain(' info  test  On the clipboard\n');
});

test('"Copy log" hands the text over within the tap (as Safari wants it)', async ({ page }) => {
	// (a stand-in clipboard catches what the page writes)
	await page.addInitScript(() => {
		const copied: string[] = [];
		Object.assign(window, { __copied: copied });
		Object.defineProperty(navigator, 'clipboard', {
			value: {
				write: async (items: ClipboardItem[]) => void copied.push(await (await items[0]!.getType('text/plain')).text()),
				writeText: async (text: string) => void copied.push(text),
			},
		});
	});
	await page.goto('/');
	await waitForApp(page);
	await logInfo(page, 'Before copying');
	await copyLog(page);
	const copied = await page.evaluate(() => (window as never as { __copied: string[] }).__copied);
	expect(copied).toHaveLength(1);
	expect(copied[0]).toMatch(/^Discipline log, copied /);
	expect(copied[0]).toContain(' info  test  Before copying\n');
});

test('the log is stored under its literal key', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page);
	await logInfo(page, 'Stored');
	await page.evaluate(() => (window as never as { __disciplineTest: { log: TestLog } }).__disciplineTest.log.flush());
	const stored = await page.evaluate(
		() =>
			new Promise<unknown>((resolve, reject) => {
				const open = indexedDB.open('keyval-store');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const get = open.result.transaction('keyval').objectStore('keyval').get('discipline-log-v1');
					get.onerror = () => reject(get.error);
					get.onsuccess = () => resolve(get.result);
				};
			}),
	);
	expect((stored as { entries: { message: string }[] }).entries.map((e) => e.message)).toContain('Stored');
});
