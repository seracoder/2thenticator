import { create } from 'zustand';
import { storage } from '../platform/storage';
import type { SortMode } from '../core/entries';

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  autoLockMinutes: number; // 0 = never (ignored while keepUnlocked is on)
  clipboardClearSeconds: number; // 0 = keep clipboard; browsers delay alarms to >= 30s
  keepUnlocked: boolean; // "remember on this computer": key stored beside the vault (opt-in, weak)
  networkIcons: boolean; // allow fetching icons for unknown issuers (sends issuer names to 3rd parties)
  privacyBlur: boolean; // blur codes until hover/focus
  badgeCountdown: boolean; // show remaining seconds on the toolbar badge
  view: 'list' | 'grid';
  sort: SortMode;
  backupReminderDays: number; // 0 = off
  lastBackupAt: number; // epoch ms of the last encrypted backup (0 = never)
  backupSnoozedUntil: number; // banner hidden until this time
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoLockMinutes: 5,
  clipboardClearSeconds: 45,
  keepUnlocked: false,
  networkIcons: false, // offline by default: nothing about your accounts leaves the browser
  privacyBlur: false,
  badgeCountdown: false,
  view: 'list',
  sort: 'custom',
  backupReminderDays: 30,
  lastBackupAt: 0,
  backupSnoozedUntil: 0,
};

interface SettingsState extends Settings {
  loaded: boolean;
  load: () => Promise<void>;
  update: (patch: Partial<Settings>) => Promise<void>;
}

const SETTINGS_KEY = 'settings';
let subscribed = false;

function pick(s: Settings): Settings {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) out[k] = s[k];
  return out as unknown as Settings;
}

export const useSettings = create<SettingsState>((set) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  load: async () => {
    const saved = await storage.get<Partial<Settings>>('local', SETTINGS_KEY);
    set({ ...DEFAULT_SETTINGS, ...saved, loaded: true });
    // Keep every open extension page in sync (popup, manager tab, ...).
    if (!subscribed) {
      subscribed = true;
      storage.onLocalChange(SETTINGS_KEY, (value) => {
        if (value && typeof value === 'object') set({ ...DEFAULT_SETTINGS, ...(value as Partial<Settings>) });
      });
    }
  },
  update: async (patch) => {
    // Merge onto what is stored, not this page's possibly-stale copy.
    const saved = await storage.get<Partial<Settings>>('local', SETTINGS_KEY);
    const next = pick({ ...DEFAULT_SETTINGS, ...saved, ...patch });
    await storage.set('local', SETTINGS_KEY, next);
    set(next);
  },
}));
