/** The desktop app's (Tauri) dialogs for Discipline files; the rest is `keel/desktop`. */
import { DesktopFiles } from 'keel/desktop';
import keelModule from '../keel-module';

export const files = new DesktopFiles(keelModule.files);
