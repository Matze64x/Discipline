/** Light or dark (Settings → Appearance): Automatic follows the system; a choice overrides it, per device. */
import { expect, test, type Page } from '@playwright/test';
import { openSettings, waitForApp } from './app';

/** The page's color (--bg) as rgb(), and the browser bar's (every theme-color meta; set from --bg) */
const bg = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
const themeColor = (page: Page) =>
	page.evaluate(() => {
		const colors = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));
		const probe = document.createElement('i');
		document.body.append(probe);
		const rgb = colors.map((c) => ((probe.style.color = c ?? ''), getComputedStyle(probe).color));
		probe.remove();
		return [...new Set(rgb)].join(' ');
	});
const BLACK = 'rgb(0, 0, 0)';
const LIGHT = 'rgb(244, 247, 249)';

test.describe('the system is dark', () => {
	test.use({ colorScheme: 'dark' });

	test('Automatic gives the dark colors; Light overrides it and survives a reload', async ({ page }) => {
		await page.goto('/');
		await waitForApp(page);
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		await expect.poll(() => bg(page)).toBe(BLACK);
		expect(await themeColor(page)).toBe(BLACK);

		const settings = await openSettings(page, 'Appearance');
		const theme = settings.getByRole('radiogroup', { name: 'Theme' });
		await expect(theme.getByRole('radio', { name: 'Automatic' })).toBeChecked();
		await theme.getByText('Light', { exact: true }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await expect.poll(() => bg(page)).toBe(LIGHT);
		expect(await themeColor(page)).toBe(LIGHT);

		await page.reload();
		await waitForApp(page);
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
		await expect.poll(() => bg(page)).toBe(LIGHT);
		await expect((await openSettings(page, 'Appearance')).getByRole('radio', { name: 'Light' })).toBeChecked();
	});
});

test.describe('the system is light', () => {
	test.use({ colorScheme: 'light' });

	test('Dark overrides it; Automatic follows the system again', async ({ page }) => {
		await page.goto('/');
		await waitForApp(page);
		await expect.poll(() => bg(page)).toBe(LIGHT);
		const theme = (await openSettings(page, 'Appearance')).getByRole('radiogroup', { name: 'Theme' });
		await theme.getByText('Dark', { exact: true }).click();
		await expect.poll(() => bg(page)).toBe(BLACK);
		await theme.getByText('Automatic', { exact: true }).click();
		await expect.poll(() => bg(page)).toBe(LIGHT);
		// a change of the system's mode applies at once under Automatic
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
	});
});
