/* Snip — service worker. Snip does its work inside the X tab; this opens it after install
   and handles Pro (license renewals, and the key the Syfer site hands over after checkout). */
importScripts('syfer-pro.js');
self.SyferPro.listen();
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install') return;
  await chrome.storage.local.set({ 'snip:open': Date.now() });
  chrome.tabs.create({ url: 'https://x.com/home' });
});
