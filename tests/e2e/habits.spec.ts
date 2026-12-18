/** Habits and the day view, operated by keyboard (the desktop way) and mouse. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openSettings, waitForApp } from './app';

test.skip(({ hasTouch }) => hasTouch === true, 'keyboard and mouse (touch: touch.spec.ts)');

/** Today is Monday, 23.11.2026, 20:00 (the data persists across reloads) */
async function open(page: Page, date = new Date(2026, 10, 23, 20, 0)) {
	await page.clock.setFixedTime(date);
	await page.goto('/');
	await waitForApp(page);
}

async function keys(page: Page, ...sequence: string[]) {
	for (const key of sequence) await page.keyboard.press(key);
}

/** Adds a habit through the editor; `fill` sets the fields beyond the name */
async function addHabit(page: Page, name: string, fill?: (dialog: Locator) => Promise<void>) {
	await keys(page, 'g', 'h', 'n');
	const dialog = page.getByRole('dialog', { name: 'New habit' });
	await dialog.getByLabel('Name').fill(name);
	await fill?.(dialog);
	await dialog.getByLabel('Name').press('Enter');
	await expect(dialog).toBeHidden();
}

const dayList = (page: Page) => page.getByRole('listbox', { name: 'Habits of the day' });
const habitList = (page: Page) => page.getByRole('listbox', { name: 'Habits' });
/** The day the habits are shown for (picked above them) */
const shownDay = (page: Page) => page.getByRole('group', { name: 'Days' }).getByRole('button', { pressed: true });
const dayRow = (page: Page, name: string) => dayList(page).getByRole('option').filter({ has: page.locator('.name').getByText(name, { exact: false }).filter({ hasText: new RegExp(`^${name}( \\((not )?done\\))?( \\(its days shown above\\))?$`) }) });

test('add habits, check off and enter amounts by keyboard', async ({ page }) => {
	await open(page);
	await expect(page.getByRole('listbox', { name: 'Habits of the day' }).getByText('No habits yet.')).toBeVisible();

	await addHabit(page, 'Meditate');
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Unit').fill('min');
		await dialog.getByLabel('Goal', { exact: true }).fill('30');
	});
	await addHabit(page, 'Run', async (dialog) => {
		await dialog.getByText('Weekly', { exact: true }).click();
		await dialog.getByLabel('Days per week').fill('3');
	});
	await expect(habitList(page)).toContainText('Meditate');
	await expect(habitList(page)).toContainText('30 min every day');
	await expect(habitList(page)).toContainText('3 times a week');

	// back to today: the list has the focus, the first habit is selected
	await keys(page, 'g', 't');
	await expect(dayList(page)).toBeFocused();
	await keys(page, ' ');
	await expect(dayRow(page, 'Meditate')).toContainText('(done)');

	// typing a number on an amount habit enters it
	await keys(page, 'ArrowDown', '2');
	const amount = page.getByRole('dialog', { name: /Read/ });
	await expect(amount.getByLabel('Amount')).toHaveValue('2');
	await page.keyboard.type('5');
	await keys(page, 'Enter');
	await expect(dayRow(page, 'Read')).toContainText('25 / 30 min');

	await keys(page, 'ArrowDown', 'Enter');
	await expect(dayRow(page, 'Run')).toContainText('1 / 3');

	// the day before: the habits started today
	await keys(page, 'ArrowLeft');
	await expect(shownDay(page)).toHaveAccessibleName(/^Sun 22\.11\./);
	await expect(dayList(page)).toContainText('Nothing due.');
	await keys(page, 't');
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 23\.11\./);

	// undo the last check-off, and Delete clears an amount
	await keys(page, 'Control+z');
	await expect(dayRow(page, 'Run')).toContainText('0 / 3');
	await keys(page, 'ArrowUp', 'Delete');
	await expect(dayRow(page, 'Read')).toContainText('0 / 30 min');

	// e edits the selected habit
	await keys(page, 'e');
	await expect(page.getByRole('dialog', { name: 'Edit habit' }).getByLabel('Name')).toHaveValue('Read');
	await keys(page, 'Escape');

	// all of it survives a reload, and the list has the focus right away
	await page.reload();
	await expect(dayRow(page, 'Meditate')).toContainText('(done)');
	await expect(dayList(page)).toBeFocused();
	await keys(page, 'ArrowDown', ' ');
	await expect(page.getByRole('dialog', { name: /Read/ })).toBeVisible();
});

test('after a click on a mark or a day button, the keys still act on the list', async ({ page }) => {
	await open(page);
	await addHabit(page, 'A');
	await addHabit(page, 'B');
	await keys(page, 'g', 't');
	await dayRow(page, 'A').locator('.mark').click();
	await expect(dayRow(page, 'A')).toContainText('(done)');
	await keys(page, 'j', ' ');
	await expect(dayRow(page, 'B')).toContainText('(done)');
	await expect(dayRow(page, 'A')).toContainText('(done)');

	await page.getByRole('button', { name: 'The week before' }).click();
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 16\.11\./);
	await keys(page, ' ');
	// (Space went to the list, not to the button: still that day)
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 16\.11\./);
	// a day picked above: the keys act on its habits
	await page.getByRole('group', { name: 'Days' }).getByRole('button', { name: /^Tue 17\.11\./ }).click();
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 17\.11\./);
	await expect(dayList(page)).toBeFocused();
	const today = page.locator('main').getByRole('button', { name: 'Today', exact: true });
	await today.click();
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 23\.11\./);
	await expect(today).toBeDisabled();
	// Shift+←: the week before, by keyboard
	await keys(page, 'Shift+ArrowLeft');
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 16\.11\./);
});

test('amounts: +1, add an amount and complete, by keys and clicks', async ({ page }) => {
	await open(page);
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('30');
		await dialog.getByLabel('Unit').fill('min');
	});
	await keys(page, 'g', 't', '+', '+');
	await expect(dayRow(page, 'Read')).toContainText('2 / 30 min');
	await keys(page, 'a');
	const dialog = page.getByRole('dialog', { name: /Read/ });
	await expect(dialog).toContainText('Day: 2 / 30 min');
	await dialog.getByLabel('Add').fill('10,5');
	await keys(page, 'Enter');
	await expect(dialog).toBeHidden();
	await expect(dayRow(page, 'Read')).toContainText('12.5 / 30 min');
	// complete: in the amount dialog (no button on the row), or c
	await expect(dayRow(page, 'Read').getByRole('button', { name: /Complete/ })).toHaveCount(0);
	await dayRow(page, 'Read').locator('.mark').click();
	await dialog.getByRole('button', { name: 'Complete +17.5 min' }).click();
	await expect(dialog).toBeHidden();
	await expect(dayRow(page, 'Read')).toContainText('30 / 30 min');
	// met: nothing to complete any more
	await keys(page, 'a');
	await expect(dialog.getByRole('button', { name: /Complete/ })).toHaveCount(0);
	await keys(page, 'Escape');
	await keys(page, 'c');
	await dayRow(page, 'Read').getByRole('button', { name: 'Add 1' }).click();
	await expect(dayRow(page, 'Read')).toContainText('31 / 30 min');
	// over the goal: complete never snaps it back
	await keys(page, 'c');
	await expect(dayRow(page, 'Read')).toContainText('31 / 30 min');
	await keys(page, 'Control+z', 'Control+z');
	await expect(dayRow(page, 'Read')).toContainText('12.5 / 30 min');
	// adding, complete adds what's missing too
	await keys(page, 'a');
	await dialog.getByRole('button', { name: 'Complete +17.5 min' }).click();
	await expect(dayRow(page, 'Read')).toContainText('30 / 30 min');
	// the list kept the focus through the clicks
	await expect(dayList(page)).toBeFocused();
});

test('a new goal counts from today; earlier days keep theirs, and say so', async ({ page }) => {
	await open(page, new Date(2026, 10, 16, 20, 0));
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('30');
	});
	await addHabit(page, 'Run', async (dialog) => {
		await dialog.getByText('Weekly', { exact: true }).click();
		await dialog.getByLabel('Days per week').fill('3');
	});
	// a week later, the goal goes up
	await open(page);
	await keys(page, 'g', 'h');
	await habitList(page).getByText('Read', { exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Edit habit' });
	await dialog.getByLabel('Goal', { exact: true }).fill('45');
	await expect(dialog).toContainText('The new goal counts from today on.');
	await dialog.getByLabel('Goal', { exact: true }).press('Enter');
	await expect(dialog).toBeHidden();
	await keys(page, 'g', 't');
	await expect(dayRow(page, 'Read')).toContainText('0 / 45');
	await expect(dayRow(page, 'Run')).toContainText('0 / 3');
	await keys(page, 'ArrowLeft');
	await expect(dayRow(page, 'Read')).toContainText('0 / 30');
	await expect(dayRow(page, 'Run')).toContainText('0 / 3');
});

test('a new unit converts the amounts so far (entries and goals), or keeps them; undo takes it back', async ({ page }) => {
	await open(page);
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('90');
		await dialog.getByLabel('Unit').fill('min');
	});
	await keys(page, 'g', 't');
	await dayRow(page, 'Read').locator('.mark').click();
	const amount = page.getByRole('dialog', { name: /Read/ });
	await amount.getByLabel('Amount').fill('120');
	await amount.getByRole('button', { name: 'Save' }).click();
	await expect(dayRow(page, 'Read')).toContainText('120 / 90 min');

	await keys(page, 'g', 'h');
	await habitList(page).getByText('Read', { exact: true }).click();
	const dialog = page.getByRole('dialog', { name: 'Edit habit' });
	// an unknown unit keeps the numbers; a known pair suggests its factor
	await dialog.getByLabel('Unit').fill('pages');
	await expect(dialog.getByRole('radio', { name: 'Keep' })).toBeChecked();
	await dialog.getByLabel('Unit').fill('h');
	await expect(dialog.getByRole('radio', { name: '÷' })).toBeChecked();
	await expect(dialog.getByLabel('Convert by')).toHaveValue('60');
	await expect(dialog).toContainText('120 min → 2 h');
	// the goal field follows (left as it was: the same goal, converted; no new one)
	await expect(dialog.getByLabel('Goal', { exact: true })).toHaveValue('1.5');
	await expect(dialog).not.toContainText('Applies to all days.');
	await dialog.getByRole('radio', { name: 'Keep' }).check();
	await expect(dialog.getByLabel('Goal', { exact: true })).toHaveValue('90');
	await dialog.getByRole('radio', { name: '÷' }).check();
	// the old number typed back is a new goal now (90 h; the habit started today: for all its days)
	await dialog.getByLabel('Goal', { exact: true }).fill('90');
	await expect(dialog).toContainText('Applies to all days.');
	await dialog.getByLabel('Goal', { exact: true }).fill('1.5');
	await expect(dialog).not.toContainText('Applies to all days.');
	await expect(dialog).toContainText('Sync your other devices first.');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog).toBeHidden();
	await keys(page, 'g', 't');
	await expect(dayRow(page, 'Read')).toContainText('2 / 1.5 h');

	// one undo takes it all back
	await keys(page, 'Control+z');
	await expect(dayRow(page, 'Read')).toContainText('120 / 90 min');
});

test('reorder, archive and delete (with undo), by clicks', async ({ page }) => {
	await open(page);
	for (const name of ['A', 'B', 'C']) await addHabit(page, name);
	const names = () => habitList(page).locator('.name').allTextContents();
	await page.getByRole('button', { name: 'Reorder' }).click();
	await page.getByRole('button', { name: 'Move “A” down' }).click();
	await expect.poll(names).toEqual(['B', 'A', 'C']);
	await page.getByRole('button', { name: 'Move “A” down' }).click();
	await expect.poll(names).toEqual(['B', 'C', 'A']);
	await page.getByRole('button', { name: 'Move “A” up' }).click();
	await expect.poll(names).toEqual(['B', 'A', 'C']);
	// leaving the tab ends reordering
	await keys(page, 'g', 't', 'g', 'h');
	await expect(page.getByRole('button', { name: 'Reorder' })).toBeVisible();
	// so does a tap on the open tab
	await page.getByRole('button', { name: 'Reorder' }).click();
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Habits' }).click();
	await expect(page.getByRole('button', { name: 'Reorder' })).toBeVisible();

	// archived: listed last; still counts today, not from tomorrow on
	await habitList(page).getByText('A', { exact: true }).click();
	await page.getByRole('dialog', { name: 'Edit habit' }).getByRole('button', { name: 'Archive' }).click();
	await expect.poll(names).toEqual(['B', 'C', 'A']);
	await expect(habitList(page).getByRole('option').filter({ has: page.locator('.name').getByText('A', { exact: true }) })).toContainText('Archived');
	await keys(page, 'g', 't');
	await expect(dayRow(page, 'A')).toBeVisible();
	await open(page, new Date(2026, 10, 24, 20, 0));
	await expect(dayList(page).getByRole('option')).toHaveCount(2);
	await expect(dayRow(page, 'A')).toHaveCount(0);

	await keys(page, 'g', 'h');
	await habitList(page).getByText('B', { exact: true }).click();
	await page.getByRole('dialog', { name: 'Edit habit' }).getByRole('button', { name: 'Delete' }).click();
	await expect.poll(names).toEqual(['C', 'A']);
	await page.getByRole('button', { name: /^Undo/ }).click();
	await expect.poll(names).toEqual(['B', 'C', 'A']);
});

test('the editor checks what is entered', async ({ page }) => {
	await open(page);
	await keys(page, 'g', 'h', 'n');
	const dialog = page.getByRole('dialog', { name: 'New habit' });
	await dialog.getByLabel('Name').fill('Run');
	await dialog.getByText('Weekly', { exact: true }).click();
	await dialog.getByLabel('Days per week').fill('8');
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByRole('alert')).toHaveText('Enter a whole number of days, at most 7.');
	await dialog.getByText('Daily', { exact: true }).click();
	for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) await dialog.getByRole('button', { name: day }).click();
	await dialog.getByRole('button', { name: 'Save' }).click();
	await expect(dialog.getByRole('alert')).toHaveText('Choose at least one weekday.');
});

test('the shortcut help lists the day keys', async ({ page }) => {
	await open(page);
	await addHabit(page, 'A');
	await keys(page, 'g', 't', '?');
	const help = page.getByRole('dialog');
	await expect(help).toContainText('0–9');
	await expect(help).toContainText('Type an amount');
	await expect(help).toContainText('Check off');
	await expect(help).toContainText('Complete');
});

test('day and week start: part of the data; a device’s old values move over once', async ({ page }) => {
	// before, they were this device's own preferences
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) localStorage.setItem('discipline-settings-v1', JSON.stringify({ dateStyle: 'DD.MM.YYYY', dayStart: 240, weekStart: 7 }));
		sessionStorage.setItem('seeded', '1');
	});
	// 02:00 with the day starting at 04:00: still the 23rd
	await open(page, new Date(2026, 10, 24, 2, 0));
	await expect(shownDay(page)).toHaveAccessibleName(/^Mon 23\.11\./);
	const settings = await openSettings(page, 'Days');
	await expect(settings.getByLabel('New day starts at')).toHaveValue('240');
	await expect(settings.getByLabel('Week starts on')).toHaveValue('7');
	// changed here, it's in the data: it stays after a reload, and the old value doesn't come back
	await settings.getByLabel('New day starts at').selectOption('00:00');
	await page.keyboard.press('Escape');
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 24\.11\./);
	// not undoable (choosing the old value again undoes it): Ctrl+Z leaves it
	await keys(page, 'Control+z');
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 24\.11\./);
	await page.reload();
	await waitForApp(page);
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 24\.11\./);
	expect(await page.evaluate(() => localStorage.getItem('discipline-settings-v1'))).not.toContain('dayStart');
});

test('the days above: week or month, the week’s dots and the period bars', async ({ page }) => {
	await open(page, new Date(2026, 10, 25, 20, 0));
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('30');
		await dialog.getByLabel('Starts').fill('02.11.2026');
	});
	await addHabit(page, 'Run', async (dialog) => {
		await dialog.getByText('Weekly', { exact: true }).click();
		await dialog.getByLabel('Days per week').fill('3');
		await dialog.getByLabel('Starts').fill('02.11.2026');
	});
	await keys(page, 'g', 't');
	const days = page.getByRole('group', { name: 'Days' });
	// Wed 25.11.: Mon met, Tue missed, today and the days after still open
	await days.getByRole('button', { name: /^Mon 23\.11\./ }).click();
	await keys(page, '3', '0', 'Enter');
	await expect(dayRow(page, 'Read')).toContainText('30 / 30');
	await expect(days.getByRole('button', { name: /^Mon 23\.11\./ })).toHaveAccessibleName('Mon 23.11., 1 of 1 done');
	await page.locator('main').getByRole('button', { name: 'Today', exact: true }).click();
	await expect(dayRow(page, 'Read')).toContainText('Week: 1 done, 1 missed.');
	const dots = dayRow(page, 'Read').locator('.dot');
	await expect(dots).toHaveCount(7);
	expect(await dots.evaluateAll((all) => all.map((d) => [...d.classList].filter((c) => ['done', 'missed', 'off', 'open', 'current'].includes(c)).join(' ')))).toEqual([
		'done',
		'missed',
		'open current',
		'open',
		'open',
		'open',
		'open',
	]);
	// a weekly goal: how far the habit is, and how far the week has run (Mon–Wed of 7 days)
	await dayRow(page, 'Run').locator('.mark').click();
	await expect(dayRow(page, 'Run').getByRole('img')).toHaveAccessibleName('33% done, 43% of the week gone');
	await expect(dayRow(page, 'Run')).toContainText('1 / 3');

	// the month: all its days; ‹ › move by a month; Today comes back
	await page.getByRole('button', { name: 'Month' }).click();
	await expect(page.getByRole('heading', { name: 'Nov 2026' })).toBeVisible();
	await expect(days.getByRole('button')).toHaveCount(30);
	await page.getByRole('button', { name: 'The month before' }).click();
	await expect(page.getByRole('heading', { name: 'Oct 2026' })).toBeVisible();
	await expect(days.getByRole('button', { pressed: true })).toHaveAccessibleName(/^Sun 25\.10\./);
	// paging by months comes back to the day picked: 31.10. → 30.09. → 31.10.
	await days.getByRole('button', { name: /^Sat 31\.10\./ }).click();
	await page.getByRole('button', { name: 'The month before' }).click();
	await expect(days.getByRole('button', { pressed: true })).toHaveAccessibleName(/^Wed 30\.09\./);
	await page.getByRole('button', { name: 'The month after' }).click();
	await expect(days.getByRole('button', { pressed: true })).toHaveAccessibleName(/^Sat 31\.10\./);
	const today = page.locator('main').getByRole('button', { name: 'Today', exact: true });
	await today.click();
	await expect(days.getByRole('button', { pressed: true })).toHaveAccessibleName(/^Wed 25\.11\./);
	await expect(today).toBeDisabled();
	// remembered on this device
	await page.reload();
	await waitForApp(page);
	await expect(page.getByRole('heading', { name: 'Nov 2026' })).toBeVisible();
	await keys(page, 'm');
	await expect(page.getByRole('heading', { name: '23.11. – 29.11.' })).toBeVisible();
});

test('the days’ rings: a piece per daily goal in its habit’s color, or one color (Settings → Appearance, per device)', async ({ page }) => {
	await open(page);
	await addHabit(page, 'Meditate');
	await addHabit(page, 'Stretch');
	await addHabit(page, 'Water', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('8');
	});
	await keys(page, 'g', 't');
	// Stretch done today, Meditate not, Water 6 of 8
	await dayRow(page, 'Stretch').locator('.mark').click();
	await dayRow(page, 'Water').click();
	await keys(page, '6', 'Enter');
	await expect(dayRow(page, 'Water')).toContainText('6 / 8');
	// (the row's click focused Water: all habits again)
	await page.keyboard.press('Escape');
	const ring = page.getByRole('group', { name: 'Days' }).getByRole('button', { name: /^Mon 23\.11\./ });
	await expect(ring).toHaveAccessibleName('Mon 23.11., 1 of 3 done');
	const colors = await page.evaluate(() => (window as unknown as { __disciplineTest: { workspace: { data: { habits: { color: string }[] } } } }).__disciplineTest.workspace.data.habits.map((h) => h.color));
	const strokes = () => ring.locator('circle').evaluateAll((all) => all.map((c) => [c.getAttribute('class')!.replace(/ ?svelte-\S+/, ''), getComputedStyle(c).stroke]));
	/** What a CSS color comes out as here */
	const computed = (css: string) =>
		page.evaluate((css) => {
			const probe = document.body.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
			probe.style.stroke = css;
			const color = getComputedStyle(probe).stroke;
			probe.remove();
			return color;
		}, css);
	const dimmed = (color: string) => computed(`color-mix(in srgb, ${color} 30%, transparent)`);
	// (in the habits' order, as their own rings today: the rest dimmed in the habit's color, the part done in it;
	// Meditate nothing yet, Stretch done, Water 6 of 8)
	expect(await strokes()).toEqual([
		['piece rest', await dimmed(colors[0]!)],
		['piece rest', await dimmed(colors[1]!)],
		['piece part', await computed(colors[1]!)],
		['piece rest', await dimmed(colors[2]!)],
		['piece part', await computed(colors[2]!)],
	]);
	// (Water's piece is a progress bar: 6 of 8 of its length)
	const [rest, part] = await ring.locator('circle').evaluateAll((all) => all.slice(3).map((c) => parseFloat(c.getAttribute('stroke-dasharray')!)));
	expect(part! / rest!).toBeCloseTo(0.75);

	const settings = await openSettings(page, 'Appearance');
	await settings.getByLabel('Day rings').selectOption('One color');
	await settings.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(settings).toBeHidden();
	expect((await strokes()).map(([kind]) => kind)).toEqual(['track', 'done']);
	await page.reload();
	await waitForApp(page);
	expect((await strokes()).map(([kind]) => kind)).toEqual(['track', 'done']);
	await expect((await openSettings(page, 'Appearance')).getByLabel('Day rings')).toHaveValue('one');
});

test('a double click is two clicks, never the amount dialog', async ({ page }) => {
	await open(page);
	await addHabit(page, 'Read', async (dialog) => {
		await dialog.getByText('Amount', { exact: true }).click();
		await dialog.getByLabel('Goal', { exact: true }).fill('30');
	});
	await keys(page, 'g', 't');
	// +1 twice in quick succession: 2, and no dialog
	await dayRow(page, 'Read').getByRole('button', { name: 'Add 1' }).dblclick();
	await expect(dayRow(page, 'Read')).toContainText('2 / 30');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the settings close with the × at their top', async ({ page }) => {
	await open(page);
	const settings = await openSettings(page);
	await settings.getByRole('button', { name: 'Close' }).click();
	await expect(settings).toBeHidden();
});

test('a week’s dots stay together, evenly spaced (today’s once jumped to the right on wide screens)', async ({ page }) => {
	// a Wednesday: days before today, today, days to come
	await open(page, new Date(2026, 10, 25, 20, 0));
	await addHabit(page, 'Meditate');
	await keys(page, 'g', 't');
	const lefts = await dayRow(page, 'Meditate').locator('.dot').evaluateAll((dots) => dots.map((d) => d.getBoundingClientRect().left));
	expect(lefts).toHaveLength(7);
	expect(new Set(lefts.slice(1).map((x, i) => Math.round(x - lefts[i]!))).size).toBe(1);

	// f focuses the selected habit (its days above, also on another week and after Today), Escape: all again
	await keys(page, 'f');
	await expect(dayRow(page, 'Meditate')).toContainText('(its days shown above)');
	// the week before it started: no row to tap, so the strip names it, with a way back to all
	await keys(page, 'Shift+ArrowLeft');
	const chip = page.getByRole('button', { name: 'Show all habits’ days, not only “Meditate”’s' });
	await expect(chip).toHaveText('Meditate ×');
	await keys(page, 't');
	await expect(chip).toBeHidden();
	await expect(dayRow(page, 'Meditate')).toContainText('(its days shown above)');
	await keys(page, 'Shift+ArrowLeft');
	await chip.click();
	await expect(chip).toBeHidden();
	await keys(page, 't', 'f');
	await expect(dayRow(page, 'Meditate')).toContainText('(its days shown above)');
	// a click on the row: the same
	await dayRow(page, 'Meditate').locator('.name').click();
	await expect(dayRow(page, 'Meditate')).not.toContainText('(its days shown above)');
	await expect(page.getByRole('dialog')).toBeHidden();
	await keys(page, 'f', 'Escape');
	await expect(dayRow(page, 'Meditate')).not.toContainText('(its days shown above)');

	// a tab comes back fresh: today, all habits
	await keys(page, 'f', 'ArrowLeft');
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 24\.11\./);
	await keys(page, 'g', 'h', 'g', 't');
	await expect(shownDay(page)).toHaveAccessibleName(/^Wed 25\.11\./);
	await expect(dayRow(page, 'Meditate')).not.toContainText('(its days shown above)');
	// so does a tap on the open tab
	await keys(page, 'f', 'ArrowLeft');
	await expect(shownDay(page)).toHaveAccessibleName(/^Tue 24\.11\./);
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Today' }).click();
	await expect(shownDay(page)).toHaveAccessibleName(/^Wed 25\.11\./);
	await expect(dayRow(page, 'Meditate')).not.toContainText('(its days shown above)');
});

test('the calendar stays below the top bar while the habits scroll, unless it would leave them too little room', async ({ page }) => {
	await page.setViewportSize({ width: 900, height: 560 });
	await open(page);
	for (const name of ['Ant', 'Bee', 'Cat', 'Dog', 'Elk', 'Fox', 'Gnu']) await addHabit(page, name);
	await keys(page, 'g', 't');
	await expect(dayList(page)).toBeFocused();
	const calendar = page.locator('.calendar');
	const header = page.locator('header').first();
	const bottom = async (l: Locator) => (await l.boundingBox())!.y + (await l.boundingBox())!.height;
	const top = async (l: Locator) => (await l.boundingBox())!.y;

	// the last habit: the page scrolls, the calendar stays right below the bar
	await keys(page, 'End');
	await expect(dayRow(page, 'Gnu')).toBeInViewport();
	expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
	expect(await top(calendar)).toBeCloseTo(await bottom(header), 0);
	await expect(page.getByRole('button', { name: 'Mon 23.11.', exact: false }).first()).toBeInViewport();

	// back up a row at a time: the selected one shows below the calendar, not under it
	for (const name of ['Fox', 'Elk', 'Dog', 'Cat', 'Bee', 'Ant']) {
		await keys(page, 'ArrowUp');
		await expect(dayRow(page, name)).toHaveAttribute('aria-selected', 'true');
		await expect.poll(async () => (await top(dayRow(page, name))) >= (await bottom(calendar)) - 1).toBe(true);
	}

	// the month is too tall to stay: it scrolls away with the habits
	await keys(page, 'm', 'End');
	await expect(dayRow(page, 'Gnu')).toBeInViewport();
	await expect.poll(async () => bottom(calendar)).toBeLessThan(await bottom(header) + 100);
});
