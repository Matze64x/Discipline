/** The desktop app's (Tauri) dialogs for Discipline files; the rest is `keel/desktop`. */
import { DesktopFiles } from 'keel/desktop';

export const files = new DesktopFiles({ fileTypeName: 'Discipline file', backupFileName: 'discipline-backup.json' });
