/** Helpers shared by the end-to-end tests. */
import { expect, type Locator, type Page } from '@playwright/test';

/** Waits until the data is loaded: only then do shortcuts and the file actions work */
export async function waitForApp(page: Page) {
	await expect(page.getByRole('listbox', { name: 'Habits of the day' })).toBeAttached();
}

/** Only what's the dialog's own: Keel's notices move into the topmost open dialog */
export const own = (l: Locator) => l.and(l.page().locator(':not(.notices *)'));

/** Opens the settings */
export async function openSettings(page: Page) {
	await page.getByRole('button', { name: 'Settings' }).click();
	const dialog = page.getByRole('dialog', { name: 'Settings' });
	await expect(dialog).toBeVisible();
	return dialog;
}

/** The banner after an import (Keel's UndoImportNotice): "Imported." with Undo import, until the next change */
export const undoImportButton = (page: Page) => page.getByRole('button', { name: 'Undo import' });

/** Clicks one of the file actions, which are in the settings (the dialog closes) */
export async function fileAction(page: Page, name: 'Import' | 'Export') {
	const dialog = await openSettings(page);
	await dialog.getByRole('button', { name, exact: true }).click();
}
