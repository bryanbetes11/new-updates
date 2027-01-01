import { readGroupList, readSavedEditor } from './reader.js';

const base = 'https://groups.songbookpro.app/dashboard/songs';
const allowed = ['http://127.0.0.1:5176', 'https://wt.mcjcchurch.com'];

async function inspect(message) {
  const listing = message.action === 'list';
  if (!listing && (!/^[a-f0-9-]{36}$/i.test(message.song?.id) || !message.group)) throw new Error('Invalid song selection.');
  const url = listing ? base : base + '/' + message.song.id + '/edit';
  // The list needs a visible frame for SongbookPro to measure row height.
  // Use a new tab, never navigate or close an existing SongbookPro tab.
  const tab = await chrome.tabs.create({ url, active: listing });
  try {
    const start = Date.now();
    while (true) {
      const state = await chrome.tabs.get(tab.id);
      if (state.status === 'complete' && state.url === url) break;
      if (Date.now() - start > 15000) throw new Error('Check your SongbookPro Groups sign-in and connection.');
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    const [response] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: listing ? readGroupList : readSavedEditor,
      args: listing ? [] : [message.group, message.song],
    });
    return response?.result || { error: 'Could not read this page. Try a SongbookPro export.' };
  } finally {
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (current?.url === url && (listing || !current.active)) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// A link alone must never authorize an import. Only the popup can arm one
// freshly opened tab, once. Navigation or a worker restart fails closed.
const live = 'https://wt.mcjcchurch.com/songs?compare=songbookpro';
const launches = new Map();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.action === 'launch-sync' && sender.url === chrome.runtime.getURL('start.html')) {
    chrome.tabs.create({ url: live }).then(tab => {
      launches.set(tab.id, Date.now() + 25000);
      respond(true);
    }, () => respond(false));
    return true;
  }
  if (message?.action === 'claim-sync' && sender.tab && sender.frameId === 0 && sender.url === live) {
    const expires = launches.get(sender.tab.id);
    launches.delete(sender.tab.id);
    respond(!!expires && Date.now() < expires);
    return;
  }
  if (!sender.tab || sender.frameId !== 0 || !sender.url || !['list', 'read'].includes(message?.action)) return false;
  const url = new URL(sender.url);
  if (!allowed.includes(url.origin) || url.pathname !== '/songs') return false;
  inspect(message).then(respond, err => respond({ error: err.message || 'Could not read SongbookPro.' }));
  return true;
});
