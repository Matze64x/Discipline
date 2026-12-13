/** Settings → App → "Open-source licenses": the third-party notices the app ships (Keel's keel-licenses). */
import { expect, test } from '@playwright/test';
import { openSettings, waitForApp } from './app';

test('Settings shows the third-party notices', async ({ page }) => {
	await page.goto('/');
	await waitForApp(page);
	const settings = await openSettings(page, 'App');
	await settings.getByRole('button', { name: 'Open-source licenses' }).click();
	const dialog = page.getByRole('dialog', { name: 'Open-source licenses' });
	await expect(dialog).toContainText('Third-party software in Discipline');
	await expect(dialog).toContainText('Mozilla Public License 2.0');
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toBeHidden();
	await expect(settings).toBeVisible();
});
