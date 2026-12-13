export type ManagerRoute = 'entries' | 'trash' | 'security' | 'sync' | 'appearance' | 'data' | 'about';

/** Opens the manager (options page), optionally on a given section. */
export function openManager(route?: ManagerRoute): void {
  const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.getURL;
  if (hasChrome && route && chrome.tabs?.create) {
    void chrome.tabs.create({ url: chrome.runtime.getURL(`options.html#${route}`) });
  } else if (hasChrome && chrome.runtime.openOptionsPage) {
    void chrome.runtime.openOptionsPage();
  } else {
    window.open(route ? `options.html#${route}` : 'options.html', '_blank');
  }
}
