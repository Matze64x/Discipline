<!--
	Settings: Keel's dialog (keel/settings: Appearance, Devices, Data, App in every app's order) with
	Discipline's parts: the date format under Appearance (this device) and Days (part of the data,
	so every synced device counts days alike; not undoable). Changes apply at once.
-->
<script lang="ts">
	import { DATE_STYLES, DAY_STARTS, formatDateAs, setPreferences, today, type DateStyle, type UtcSeconds } from '../core';
	import { DaysSection, SettingsDialog, type DaysChange } from 'keel/settings';
	import { settings } from './settings.svelte';
	import { updates } from './updates.svelte';
	import type { DisciplineSync } from './sync';
	import { formatDay } from './display';
	import type { Workspace } from './workspace.svelte';

	let {
		workspace,
		sync,
		busy,
		loadFailed,
		onimport,
		onexport,
		onclear,
		onclose,
	}: {
		workspace: Workspace;
		sync: DisciplineSync;
		/** The data isn't loaded (yet): no file actions */
		busy: boolean;
		/** The stored data couldn't be read: clearing it is the way out */
		loadFailed: boolean;
		/** The file actions; each closes the dialog first. They must start right in the click
		 * (browsers allow a file chooser or download only directly after one) */
		onimport: () => void;
		onexport: () => void;
		/** Deletes the data on this device (confirmed in the dialog); closes the dialog */
		onclear: () => void;
		onclose: () => void;
	} = $props();
	const sample = today();

	const changeDays = (changes: DaysChange) =>
		workspace.edit(changes.dayStart !== undefined ? 'Change the day start' : 'Change the week start', (d, now) => setPreferences(d, changes, now), {
			// (choosing the old value again undoes it: no Mod+Z step; user 2026-12-07)
			undoable: false,
		});
</script>

<SettingsDialog
	bind:theme={settings.theme}
	{workspace}
	{sync}
	{updates}
	formatDate={(ms) => formatDay(Math.floor(ms / 1000) as UtcSeconds)}
	{busy}
	{loadFailed}
	clears="all habits and entries"
	{onimport}
	{onexport}
	{onclear}
	{onclose}
>
	{#snippet appearance()}
		<label for="date-style">Date format</label>
		<select id="date-style" value={settings.dateStyle} onchange={(e) => (settings.dateStyle = e.currentTarget.value as DateStyle)}>
			{#each DATE_STYLES as style (style)}
				<option value={style}>{style} ({formatDateAs(sample, style)})</option>
			{/each}
		</select>
		<label for="ring-colors">Day rings</label>
		<select id="ring-colors" value={settings.ringColors ? 'habits' : 'one'} onchange={(e) => (settings.ringColors = e.currentTarget.value === 'habits')}>
			<option value="habits">Each habit's color</option>
			<option value="one">One color</option>
		</select>
		<!-- ("On this device only." is in the theme's note above, for all of Appearance) -->
	{/snippet}
	<DaysSection dayStart={workspace.data.preferences.dayStart} weekStart={workspace.data.preferences.weekStart} dayStarts={DAY_STARTS} disabled={busy} onchange={changeDays} />
</SettingsDialog>
