<script lang="ts">
	import { tick, untrack } from 'svelte';
	import DayView from './lib/DayView.svelte';
	import HabitsView from './lib/HabitsView.svelte';
	import StatsView from './lib/stats/StatsView.svelte';
	import { AppHeader, errorMessage, NoticeMessage, Notices, notices, ShortcutHelp, shortcuts, UndoImportNotice } from 'keel/ui';
	import ImportDialog from './lib/ImportDialog.svelte';
	import SettingsDialog from './lib/SettingsDialog.svelte';
	import { Workspace, type ImportCandidate } from './lib/workspace.svelte';
	import { SyncManager, SyncSwitch } from 'keel/sync';
	import { log } from 'keel/log';
	import { makeSync, SYNC_NAMES } from './lib/sync';
	import { setPreferences, syncFormat } from './core';
	import { clock } from './lib/clock.svelte';
	import { forgetOldPreferences, oldPreferences, settings } from './lib/settings.svelte';
	import { updates } from './lib/updates.svelte';
	import { keelSettings } from './lib/keel-settings';
	import { NoProfile } from 'keel/settings';

	const SECTIONS = [
		{ id: 'today', label: 'Today', keys: 'g t' },
		{ id: 'habits', label: 'Habits', keys: 'g h' },
		{ id: 'stats', label: 'Stats', keys: 'g s' },
	] as const;
	let section = $state<(typeof SECTIONS)[number]['id']>('today');

	/** Shows a tab, from its top (each tab resets itself when it's left). The open tab again (user
	 * 2026-12-02, as in Clavile): back to its start, or, already there, a smooth scroll to the top. */
	function go(id: typeof section) {
		if (id !== section) {
			section = id;
			window.scrollTo(0, 0);
			return;
		}
		const view = { today: dayView, habits: habitsView, stats: statsView }[id];
		if (view?.reset()) void tick().then(() => window.scrollTo(0, 0));
		else window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	const workspace = new Workspace();

	const sync = makeSync(workspace);

	// end-to-end tests reach the app and drive the sync through this (dev builds only; removed from
	// production builds)
	if (import.meta.env.DEV || import.meta.env.VITE_E2E) Object.assign(window, { __disciplineTest: { workspace, SyncManager, notices, sync, format: syncFormat, names: SYNC_NAMES, log } });
	let loadError = $state<string | null>(null);
	// Keel's settings (desktop: keel-settings.json) first: the workspace and the updates read them
	// when they start (never throws)
	const keelSettingsLoaded = keelSettings.load();
	$effect(() => {
		const stop = keelSettingsLoaded
			.then(() => workspace.start())
			.then(async (stopWorkspace) => {
				// syncing starts once the data is loaded
				const stopSync = await sync.start().catch((e: unknown) => {
					notices.error(`Syncing can’t start: ${errorMessage(e)}`);
					return () => {};
				});
				return () => {
					stopSync();
					stopWorkspace();
				};
			})
			.catch((e: unknown) => {
				loadError = errorMessage(e);
				return () => {};
			});
		return () => void stop.then((f) => f());
	});

	// the installed web app: its service worker, and new versions (see updates.svelte.ts)
	$effect(() => {
		// ("Update" restarts the desktop app without its close handler: the backup is written first)
		const stop = keelSettingsLoaded.then(() => updates.start(() => workspace.settled().then(() => workspace.flushBackup())));
		return () => void stop.then((f) => f());
	});
	/** "New version available" was closed (until the next start) */
	let updateDismissed = $state(false);

	// "today" follows the data's day start (shared by all synced devices)
	$effect(() => {
		clock.dayStart = workspace.data.preferences.dayStart;
	});

	/**
	 * The day and week start used to be this device's own preferences: if they were set and the
	 * data has none yet, they move into the data (once; afterwards the data's apply). Only into a
	 * profile: with none yet (a new install, or old data with nothing in it), once one is made.
	 */
	$effect(() => {
		if (workspace.ready && workspace.hasProfile && oldPreferences()) untrack(() => void movePreferencesIntoData());
	});
	let movingPreferences = false;
	async function movePreferencesIntoData() {
		if (movingPreferences) return;
		movingPreferences = true;
		const old = oldPreferences();
		try {
			// (checked inside the edit: a sync or another tab may have set them meanwhile)
			if (old) await workspace.edit('Day and week start', (d, now) => (d.preferences.edited === null ? setPreferences(d, old, now) : d), { undoable: false });
			forgetOldPreferences();
		} catch (e) {
			notices.error(`The day and week start couldn’t be taken over: ${errorMessage(e)}`);
		} finally {
			movingPreferences = false;
		}
	}

	// raw: a proxy would break the identity check of `candidate.from` in the workspace
	let candidate = $state.raw<ImportCandidate | null>(null);
	function closeDialog() {
		candidate = null;
	}
	// another tab changed the data: a planned import is based on old data, so drop it
	$effect(() => {
		void workspace.revision;
		candidate = null;
	});

	let settingsOpen = $state(false);
	let habitsView = $state<HabitsView>();
	let dayView = $state<DayView>();
	let statsView = $state<StatsView>();

	/** `undo`: offer to undo the last change (e.g. after deleting) */
	function notify(text: string, undo = false) {
		notices.info(text, undo);
	}

	function undo() {
		void run(async () => {
			const label = await workspace.undo();
			return label ? `Undone: ${label}` : 'Nothing to undo.';
		});
	}

	function redo() {
		void run(async () => {
			const label = await workspace.redo();
			return label ? `Redone: ${label}` : 'Nothing to redo.';
		});
	}

	$effect(() => {
		window.addEventListener('keydown', shortcuts.handle);
		return () => window.removeEventListener('keydown', shortcuts.handle);
	});

	$effect(() =>
		shortcuts.add([
			// also in dialogs (outside text fields), so the help can show e.g. the editor's keys
			{ keys: ['?'], description: 'Show the keyboard shortcuts', group: 'General', inDialog: true, when: () => !shortcuts.helpOpen, run: () => (shortcuts.helpOpen = true) },
			{ keys: ['Mod+z'], description: 'Undo the last change', group: 'General', when: () => !busy, run: undo },
			{ keys: ['Mod+Shift+z', 'Mod+y'], description: 'Redo', group: 'General', when: () => !busy, run: redo },
			{ keys: ['Mod+,'], description: 'Settings', group: 'General', inFields: true, run: () => (settingsOpen = true) },
			...SECTIONS.map((s) => ({ keys: [s.keys], description: `Go to ${s.label.toLowerCase()}`, group: 'General', run: () => go(s.id) })),
			{ keys: ['Mod+o'], description: 'Import a file', group: 'File', inFields: true, when: () => !busy, run: importFile },
			{ keys: ['Mod+s'], description: 'Export the file', group: 'File', inFields: true, when: () => !busy && workspace.hasProfile, run: exportFile },
		]),
	);

	let runs = 0;
	/** The run whose message is shown (0: none of them) */
	let shownBy = 0;
	/** Runs an action and shows a failure instead of losing it in the console. */
	async function run(action: () => Promise<string | null>) {
		const id = ++runs;
		try {
			const text = await action();
			// an action that finishes late must not replace or clear the message of one started
			// after it; errors always show
			if (id < shownBy) return;
			if (text) notices.info(text);
			else notices.clearInfo();
			shownBy = text ? id : 0;
		} catch (e) {
			notices.error(`Something went wrong: ${errorMessage(e)}`);
		}
	}

	let fileInput: HTMLInputElement;

	function onFileChosen() {
		const file = fileInput.files?.[0];
		fileInput.value = ''; // so choosing the same file again triggers a change too
		if (file) {
			void run(async () => {
				candidate = await workspace.planImportFile(file.name, await file.text());
				return null;
			});
		}
	}

	/** The browser picks the file with the file input; the desktop app with its own dialog */
	function importFile() {
		if (!workspace.isDesktop) return fileInput.click();
		void run(async () => {
			candidate = await workspace.chooseImport();
			return null;
		});
	}

	/** `name`: the profile's name to keep when the file names it differently (`nameInFile`) */
	function applyImport(name: 'here' | 'file') {
		const chosen = candidate;
		closeDialog();
		if (chosen?.ok) {
			void run(async () => {
				await workspace.applyImport(chosen, { name });
				// (UndoImportNotice says "Imported.", with Undo import)
				return null;
			});
		}
	}

	function exportFile() {
		// no await before exportFile: browsers only allow sharing/downloading directly after a click
		void run(async () => ((await workspace.exportFile()) ? 'Exported.' : null));
	}

	const busy = $derived(!workspace.ready || loadError !== null);
</script>

<!-- iOS grays out files for a strict filter on some versions, so text files are allowed too -->
<input type="file" accept=".json,application/json,text/plain" hidden bind:this={fileInput} onchange={onFileChosen} />

<AppHeader
	title="Discipline"
	tabs={SECTIONS}
	current={section}
	ontab={(id) => go(id as typeof section)}
	onhelp={() => (shortcuts.helpOpen = true)}
	onsettings={() => (settingsOpen = true)}
	settingsKeys="Mod+,"
>
	{#snippet tools()}<SyncSwitch {sync} />{/snippet}
</AppHeader>

<main>
	{#if loadError}
		<p class="notice error" role="alert">Your data can't be loaded: {loadError}{workspace.unreadable ? ' To start over, clear it in Settings.' : ''}</p>
	{:else if workspace.ready && !workspace.hasProfile}
		<!-- data is always in a profile: a new install (or all deleted) makes one, or syncs to get one -->
		<NoProfile {workspace} onimport={importFile} />
	{:else if workspace.ready}
		<!-- each view stays mounted (keeps its selection); only the shown one is active -->
		<div hidden={section !== 'today'}>
			<DayView
				bind:this={dayView}
				{workspace}
				active={section === 'today'}
				onnewhabit={() => {
					section = 'habits';
					habitsView?.openNew();
				}}
				onedithabit={(habit) => {
					section = 'habits';
					habitsView?.openEdit(habit);
				}}
			/>
		</div>
		<div hidden={section !== 'habits'}>
			<HabitsView bind:this={habitsView} {workspace} active={section === 'habits'} {notify} />
		</div>
		<div hidden={section !== 'stats'}>
			<StatsView
				bind:this={statsView}
				{workspace}
				active={section === 'stats'}
				onnewhabit={() => {
					section = 'habits';
					habitsView?.openNew();
				}}
			/>
		</div>
	{/if}
</main>

<Notices undo={{ available: !!workspace.undoLabel, run: undo, keys: 'Mod+z' }}>
	<UndoImportNotice {workspace} />
	{#if workspace.backupError}
		<NoticeMessage error ondismiss={() => (workspace.backupError = null)}>The backup file couldn't be written: {workspace.backupError} It's tried again with the next change.</NoticeMessage>
	{/if}
	{#if updates.available && !updates.manual && settings.updates === 'ask' && !updateDismissed}
		<NoticeMessage ondismiss={() => (updateDismissed = true)}>
			New version available.
			<!-- (e.g. its download hung: Keel gives up after a while, and Update can be tapped again) -->
			{#if updates.failure}{updates.failure}{/if}
			{#snippet actions()}
				<button class="link" disabled={updates.busy} onclick={() => void updates.apply()}>{updates.updating ? 'Updating…' : 'Update'}</button>
			{/snippet}
		</NoticeMessage>
	{/if}
</Notices>

{#if shortcuts.helpOpen}
	<ShortcutHelp onclose={() => (shortcuts.helpOpen = false)} />
{/if}

{#if settingsOpen}
	<SettingsDialog
		{workspace}
		{sync}
		{busy}
		loadFailed={workspace.unreadable}
		onimport={() => {
			settingsOpen = false;
			importFile();
		}}
		onexport={() => {
			settingsOpen = false;
			exportFile();
		}}
		onclear={() => {
			settingsOpen = false;
			const failed = workspace.unreadable;
			void run(async () => {
				await workspace.clear();
				// (nothing was started on data that couldn't be loaded: start again, on the cleared data)
				if (failed) location.reload();
				return 'Cleared the data on this device.';
			});
		}}
		onclose={() => (settingsOpen = false)}
	/>
{/if}

{#if candidate}
	<ImportDialog {candidate} onapply={applyImport} onclose={closeDialog} />
{/if}

<style>
	/* a centered column (Keel's guideline: lists and settings 44rem) */
	main {
		max-width: 44rem;
		margin: 0 auto;
		/* (room below the last row for a notice that stays, e.g. the import's) */
		padding: 0 env(safe-area-inset-right) calc(5rem + env(safe-area-inset-bottom)) env(safe-area-inset-left);
	}
	.notice {
		margin: 0.75rem 0.75rem 0;
		padding: 0.5rem 0.75rem;
		border-radius: 0.5rem;
		background: var(--accent-soft);
	}
	.notice.error {
		background: none;
		border: 1px solid var(--negative);
		color: var(--negative);
	}
</style>
