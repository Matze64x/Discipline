import { log } from 'keel/log';
import { APP_VERSION } from 'keel/updates';
import { mount } from 'svelte';
import 'keel/ui/base.css';
import 'keel/ui/adaptive.css';
import './app.css';
import { followTheme, preventPinchZoom } from 'keel/ui';
import App from './App.svelte';
import { settings } from './lib/settings.svelte';

// the diagnostics log (Settings → Copy log), first: lines from the start on are kept
void log.start({ storageKey: 'discipline-log-v1', appName: 'Discipline', version: APP_VERSION });

// no zooming on a touch screen, like an app (user 2026-11-25): iOS Safari ignores the viewport's
// user-scalable=no (keel: only on touch screens; a PC keeps the browser's zoom)
preventPinchZoom();

// light or dark as chosen in Settings (Automatic: the system's), before anything shows
followTheme(() => settings.theme);

// (the installed web app's service worker is registered by `updates.svelte.ts`, started in App)
mount(App, { target: document.getElementById('app')! });
