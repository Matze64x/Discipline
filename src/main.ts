import { mount } from 'svelte';
import 'keel/ui/base.css';
import 'keel/ui/mobile-first.css';
import './app.css';
import { preventPinchZoom } from 'keel/ui';
import App from './App.svelte';

// no zooming, like an app (user 2026-11-25): iOS Safari ignores the viewport's user-scalable=no
preventPinchZoom();

// (the installed web app's service worker is registered by `updates.svelte.ts`, started in App)
mount(App, { target: document.getElementById('app')! });
