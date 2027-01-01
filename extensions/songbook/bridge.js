// Bridge only genuine user clicks on the signed-in ServeSync review screen.
// No page-controlled URLs, API tokens, background sync or extension storage.
if (['http://127.0.0.1:5176', 'https://wt.mcjcchurch.com'].includes(location.origin)) {
  let lastList;
  let running = false;
  const announce = () => {
    document.documentElement.setAttribute('data-sbp-bridge', '1');
    document.documentElement.setAttribute('data-sbp-sync', '1');
  };
  if (document.documentElement) announce();
  else document.addEventListener('DOMContentLoaded', announce, { once: true });

  async function transfer(trigger) {
    if (!trigger || trigger.disabled || running || location.pathname !== '/songs') return;
    const action = trigger.dataset.sbpAction;
    const token = trigger.dataset.sbpToken;
    if (!token || !['list', 'read', 'sync'].includes(action)) return;
    const send = payload => {
      if (trigger.isConnected && trigger.dataset.sbpToken === token) {
        trigger.dispatchEvent(new CustomEvent('ss-songbook', { bubbles: true, detail: JSON.stringify(payload) }));
      }
    };
    running = true;
    send({ type: 'busy' });
    try {
      if (action !== 'read') {
        lastList = null;
        const result = await chrome.runtime.sendMessage({ action: 'list' });
        if (result.error) throw new Error(result.error);
        lastList = { ...result, token };
        if (action === 'list') return send({ type: 'list', ...result });
        if (result.group !== 'MCJC Worship') throw new Error('Switch SongbookPro Groups to MCJC Worship before syncing.');
        // The signed-in app calculates matches synchronously. Only the IDs
        // of saved, eligible arrangements cross back into this extension.
        delete trigger.dataset.sbpIds;
        send({ type: 'sync-list', ...result });
        if (!trigger.dataset.sbpIds || trigger.dataset.sbpIds === '[]') return;
      }
      {
        if (lastList?.token !== token) throw new Error('Compare the libraries again.');
        const requested = new Set(JSON.parse(trigger.dataset.sbpIds || '[]'));
        const rows = lastList.songs.filter(song => requested.has(song.id));
        if (!rows.length || rows.length > 20 || rows.length !== requested.size) throw new Error('Choose up to 20 saved songs.');
        const charts = [], failed = [];
        for (const song of rows) {
          if (!trigger.isConnected || trigger.dataset.sbpToken !== token || location.pathname !== '/songs') return;
          send({ type: 'busy', label: 'Reading ' + (charts.length + failed.length + 1) + ' of ' + rows.length + '…' });
          const result = await chrome.runtime.sendMessage({ action: 'read', group: lastList.group, song });
          if (result.error) failed.push(song.title + ' — ' + result.error);
          else charts.push(result);
        }
        send({ type: action === 'sync' ? 'sync-charts' : 'charts', charts, failed });
      }
    } catch (error) {
      send({ type: 'error', message: error.message || 'Refresh ServeSync and try again.' });
    } finally { running = false; }
  }
  document.addEventListener('click', event => {
    if (event.isTrusted) void transfer(event.target.closest?.('button[data-sbp-action]'));
  }, true);

  if (location.href === 'https://wt.mcjcchurch.com/songs?compare=songbookpro') {
    chrome.runtime.sendMessage({ action: 'claim-sync' }).then(granted => {
      if (!granted) return;
      const find = () => {
        const button = document.querySelector('button[data-sbp-action="sync"]:not(:disabled)');
        if (!button) return;
        observer.disconnect();
        clearTimeout(timeout);
        void transfer(button);
      };
      const observer = new MutationObserver(find);
      const timeout = setTimeout(() => observer.disconnect(), 25000);
      observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
      find();
    }).catch(() => {});
  }
}
