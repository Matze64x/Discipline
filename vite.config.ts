import { svelte } from '@sveltejs/vite-plugin-svelte';
import { keelModule } from 'keel/module/vite';
import { appVersion, pwaOptions } from 'keel/updates/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

// GitHub Pages serves the app below the repository name; everything else (dev server, desktop
// app) serves it at the root. playwright.config.ts sets DISCIPLINE_BASE for the published build
// (dist-pages, which CI then deploys) and the update tests' builds.
const base = process.env['DISCIPLINE_BASE'] ?? '/';

// https://vite.dev/config/
export default defineConfig({
	base,
	plugins: [
		svelte(),
		// the version (__APP_VERSION__, version.json) from git, or DISCIPLINE_VERSION (+ _SUFFIX: a
		// second build for the update tests); also keeps Keel out of the dev server's pre-bundling
		appVersion('DISCIPLINE'),
		// installable web app that works offline, with Keel's service worker settings (src/sw/sw.ts;
		// `updates.svelte.ts` registers it; none in the desktop app, which ships its files itself)
		VitePWA(
			pwaOptions({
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
			}),
		),
		// keel-module.js: Discipline's data format, merge and names for Keel's desktop app, which syncs
		// in the app's place while it's closed (the desktop app writes it into its data folder at start)
		keelModule('src/keel-module.ts'),
	],
	test: {
		include: ['tests/**/*.test.ts'],
	},
});
