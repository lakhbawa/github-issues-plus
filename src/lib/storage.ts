import type { NotifPrefs } from './notifications';

export interface Settings {
  clickToEdit: boolean;
  progressBar: boolean;
  inlineTitle: boolean;
  quickEdit: boolean;
  viewModeCheckboxes: boolean;
  richComposer: boolean;
  activityTabs: boolean;
  /** Tab shown when an issue opens; 'last' reopens whichever tab was used last. */
  defaultActivityTab: 'comments' | 'all' | 'history' | 'last';
  issueSearch: boolean;
  notifications: boolean;
  /** Which kinds of notification go to the Direct tab (the rest go to Watching). */
  notifDirect: NotifPrefs['direct'];
  notifShowCI: boolean;
  notifHideBots: boolean;
  notifDesktop: boolean;
  notifHideGitHubInbox: boolean;
  mutedRepos: string[];
}

export const DEFAULT_SETTINGS: Settings = {
  clickToEdit: true,
  progressBar: true,
  inlineTitle: true,
  quickEdit: true,
  viewModeCheckboxes: true,
  richComposer: true,
  activityTabs: true,
  defaultActivityTab: 'comments',
  issueSearch: true,
  notifications: true,
  notifDirect: { assigned: true, mentions: true, owned: true, replies: true },
  notifShowCI: false,
  notifHideBots: true,
  notifDesktop: true,
  notifHideGitHubInbox: false,
  mutedRepos: [],
};

export function notifPrefs(s: Settings): NotifPrefs {
  return { direct: s.notifDirect, showCI: s.notifShowCI, hideBots: s.notifHideBots, mutedRepos: s.mutedRepos };
}

export async function getToken(): Promise<string | null> {
  const { token } = await chrome.storage.local.get('token');
  return typeof token === 'string' && token ? token : null;
}

export async function setToken(token: string | null): Promise<void> {
  if (token) await chrome.storage.local.set({ token });
  else await chrome.storage.local.remove('token');
}

/** Classic token with only the `notifications` scope (the notifications API rejects fine-grained tokens). */
export async function getNotifToken(): Promise<string | null> {
  const { notifToken } = await chrome.storage.local.get('notifToken');
  return typeof notifToken === 'string' && notifToken ? notifToken : null;
}

export async function setNotifToken(token: string | null): Promise<void> {
  if (token) await chrome.storage.local.set({ notifToken: token });
  else await chrome.storage.local.remove('notifToken');
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.sync.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

export async function setSettings(settings: Settings): Promise<void> {
  await chrome.storage.sync.set({ settings });
}

const DRAFT_PREFIX = 'draft:';

export interface Draft {
  body: string;
  baseUpdatedAt: string;
  savedAt: number;
}

export async function getDraft(key: string): Promise<Draft | null> {
  const k = DRAFT_PREFIX + key;
  const res = await chrome.storage.local.get(k);
  return (res[k] as Draft | undefined) ?? null;
}

export async function setDraft(key: string, draft: Draft): Promise<void> {
  await chrome.storage.local.set({ [DRAFT_PREFIX + key]: draft });
}

export async function clearDraft(key: string): Promise<void> {
  await chrome.storage.local.remove(DRAFT_PREFIX + key);
}
