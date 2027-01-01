const sync = document.querySelector('button');
sync.addEventListener('click', async event => {
  if (!event.isTrusted || sync.disabled) return;
  sync.disabled = true;
  try {
    const started = await chrome.runtime.sendMessage({ action: 'launch-sync' });
    if (started) return window.close();
  } catch { /* Display a retry hint if the extension was reloaded. */ }
  document.querySelector('footer').textContent = 'Could not open ServeSync. Reload the extension and try again.';
  sync.disabled = false;
});
