import { activeEntries, type Entry } from './entries';

const DAY = 86_400_000;

export interface ReminderSettings {
  backupReminderDays: number; // 0 = off
  lastBackupAt: number; // 0 = never
  backupSnoozedUntil: number;
}

/**
 * Should the "back up your codes" banner show? Never-backed-up vaults are nudged after 1 day,
 * otherwise after `backupReminderDays` since the last encrypted backup.
 */
export function backupDue(settings: ReminderSettings, entries: Entry[], now = Date.now()): boolean {
  const live = activeEntries(entries);
  if (live.length === 0 || settings.backupReminderDays === 0) return false;
  if (settings.backupSnoozedUntil > now) return false;
  if (settings.lastBackupAt > 0) return now - settings.lastBackupAt > settings.backupReminderDays * DAY;
  const oldest = Math.min(...live.map((e) => e.createdAt));
  return now - oldest > DAY;
}
