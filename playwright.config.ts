import { defineConfig } from '@playwright/test';
import { e2eConfig } from 'keel/test/playwright';

// End-to-end tests (Keel's setup: the dev server, the build as published below /Discipline/, two
// builds for the update tests; ports 5410–5419). Run with: npm run test:e2e (in Docker, as in CI)
export default defineConfig(e2eConfig({ name: 'Discipline', envPrefix: 'DISCIPLINE', port: 5410 }));
