/** Helpers shared by the end-to-end tests. */
import { expect, type Locator, type Page } from '@playwright/test';
import { makeProfile } from 'keel/test/playwright';

/**
 * Waits until the data is loaded: only then do shortcuts and the file actions work. A new install
 * has no profile (Keel's NoProfile asks for one): it makes one ("Mine"), unless `profile` is false
 * (then it waits for either).
 */
export async function waitForApp(page: Page, { profile = true } = {}) {
	const days = page.getByRole('listbox', { name: 'Habits of the day' });
	const prompt = page.getByRole('region', { name: 'New profile' });
	await expect(days.or(prompt)).toBeAttached();
	if (profile && (await prompt.count()) > 0) await makeProfile(page);
	if (profile) await expect(days).toBeAttached();
}

/** Only what's the dialog's own: Keel's notices move into the topmost open dialog */
export const own = (l: Locator) => l.and(l.page().locator(':not(.notices *)'));

/** Settings' sections (Keel's SettingsDialog is a menu: each opens as a pane; Days is ours) */
export type SettingsSection = 'Appearance' | 'Days' | 'Sync' | 'Data' | 'App';

/** Opens the settings, on a section's pane if given (else the menu) */
export async function openSettings(page: Page, section?: SettingsSection) {
	await page.getByRole('button', { name: 'Settings' }).click();
	const dialog = page.getByRole('dialog', { name: 'Settings' });
	await expect(dialog).toBeVisible();
	if (section) await settingsPane(dialog, section);
	return dialog;
}

/** In the open settings, goes to a section's pane (back to the menu first if another is open) */
export async function settingsPane(dialog: Locator, section: SettingsSection) {
	const back = dialog.getByRole('button', { name: 'Settings', exact: true });
	if (await back.isVisible()) await back.click();
	await dialog.getByRole('button', { name: section, exact: true }).click();
	await expect(back).toBeVisible();
}

/** The banner after an import (Keel's UndoImportNotice): "Imported." with Undo import, until the next change */
export const undoImportButton = (page: Page) => page.getByRole('button', { name: 'Undo import' });

/** Clicks one of the file actions, which are in the settings (the dialog closes) */
export async function fileAction(page: Page, name: 'Import' | 'Export') {
	const dialog = await openSettings(page, 'Data');
	await dialog.getByRole('button', { name, exact: true }).click();
}
