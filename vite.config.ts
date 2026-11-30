import { svelte } from '@sveltejs/vite-plugin-svelte';
import { appVersion } from 'keel/updates/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves the app below the repository name; everything else (dev server, desktop
// app) serves it at the root. The deploy workflow sets DISCIPLINE_BASE.
const base = process.env['DISCIPLINE_BASE'] ?? '/';

// https://vite.dev/config/
export default defineConfig({
	base,
	plugins: [
		svelte(),
		// the version (__APP_VERSION__, version.json) from git, or DISCIPLINE_VERSION (+ _SUFFIX: a
		// second build for the update tests); also keeps Keel out of the dev server's pre-bundling
		appVersion('DISCIPLINE'),
		// installable web app that works offline; the service worker is registered in main.ts
		// (only in browsers, not in the desktop app)
		VitePWA({
			// the desktop app ships its files itself, so it gets no service worker
			disable: Boolean(process.env['TAURI_ENV_PLATFORM']),
			// our own service worker (src/sw/sw.ts): it installs a new version only as the update
			// setting allows (automatic, or after "Update"); `updates.svelte.ts` registers it and
			// switches versions, never while the app is in use unless the user asks (both from Keel)
			strategies: 'injectManifest',
			srcDir: 'src/sw',
			filename: 'sw.ts',
			registerType: 'prompt',
			injectRegister: false,
			// icons made from icons/*.svg (see icons/README.md)
			manifest: {
				id: '.',
				name: 'Discipline',
				short_name: 'Discipline',
				description: 'Habit tracker',
				start_url: '.',
				scope: '.',
				display: 'standalone',
				background_color: '#f4f7f9',
				theme_color: '#ffffff',
				icons: [
					{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
					{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
					// (on a full square: Android cuts its own shape out of it)
					{ src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
				],
			},
			// the app's data lives in IndexedDB, not in this cache; version.json is never cached
			injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png}'] },
		}),
	],
	test: {
		include: ['tests/**/*.test.ts'],
	},
});
