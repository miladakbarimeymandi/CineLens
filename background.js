// CineLens background: when the extension is updated, show a small "NEW" badge once.
// The popup clears it when opened. No network requests, no data collection.
chrome.runtime.onInstalled.addListener(function (d) {
  if (d.reason !== 'update') return;
  chrome.storage.local.set({ cinelensWhatsNew: chrome.runtime.getManifest().version });
  chrome.action.setBadgeBackgroundColor({ color: '#2dd4bf' });
  chrome.action.setBadgeText({ text: 'NEW' });
});
