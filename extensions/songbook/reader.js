// Each function runs in an isolated world in a new tab. Only read the
// signed-in group's rendered song rows or the requested editor's form.
export async function readGroupList() {
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const groupName = () => document.querySelector('button[aria-label="Profile menu"] h1')?.textContent.trim();
  const anchors = () => [...document.querySelectorAll('a[href^="/dashboard/songs/"]')]
    .filter(a => /^\/dashboard\/songs\/[0-9a-f-]{36}$/i.test(a.pathname) && a.querySelector('h1'));
  const started = Date.now();
  // The virtualizer mounts a single measurement row before rendering its
  // viewport. Never treat that transient row as the MCJC catalogue.
  let stableSince = started;
  let previousCount = 0;
  while (Date.now() - started < 30000) {
    const count = anchors().length;
    if (count !== previousCount) {
      previousCount = count;
      stableSince = Date.now();
    }
    if (groupName() && count > 1 && Date.now() - stableSince >= 450) break;
    await pause(150);
  }
  const first = anchors()[0];
  const group = groupName();
  if (!first || !group) return { error: 'Open SongbookPro Groups, sign in and check your Songs list.' };
  if (group === 'MCJC Worship' && anchors().length < 2) return { error: 'The song list did not finish loading. Keep Brave visible and try again.' };
  const filtered = () => document.querySelector('input[placeholder="Search..."]')?.value;
  if (filtered()) return { error: 'Clear the SongbookPro search before comparing.' };
  let scroll = first.parentElement;
  while (scroll && !(scroll.scrollHeight > scroll.clientHeight && /auto|scroll/.test(getComputedStyle(scroll).overflowY))) {
    scroll = scroll.parentElement;
  }
  if (scroll) scroll.scrollTop = 0;
  const found = new Map();
  const height = scroll?.scrollHeight;
  const rowHeight = first.parentElement.getBoundingClientRect().height;
  const expected = scroll && rowHeight && height % rowHeight === 0 ? height / rowHeight : 0;
  if (group === 'MCJC Worship' && !scroll) return { error: 'The full MCJC song list is not ready. Please scan again.' };
  let previous = -1;
  while (true) {
    if (groupName() !== group || filtered() || location.pathname !== '/dashboard/songs' ||
      scroll && (!scroll.isConnected || height !== scroll.scrollHeight)) return { error: 'The list changed. Compare again.' };
    for (const link of anchors()) {
      const heading = link.querySelector('h1');
      const id = link.pathname.split('/').pop();
      const title = heading.textContent.trim();
      const artist = heading.parentElement.querySelector('span')?.textContent.trim() || '';
      const key = heading.parentElement.nextElementSibling?.querySelector('span')?.textContent.trim() || '';
      if (title) found.set(id, { id, title, artist, key });
    }
    if (!scroll || found.size === expected || scroll.scrollTop + scroll.clientHeight >= height - 1) break;
    if (scroll.scrollTop === previous || Date.now() - started > 55000) return { error: 'Could not finish scanning. Keep the list tab open or upload an .sbp export.' };
    previous = scroll.scrollTop;
    const oldFirst = anchors()[0]?.pathname;
    await new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (anchors()[0]?.pathname !== oldFirst) finish();
      });
      const timer = setTimeout(finish, 900);
      function finish() { observer.disconnect(); clearTimeout(timer); resolve(); }
      observer.observe(scroll, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
      scroll.scrollTop += Math.max(1, Math.floor(scroll.clientHeight * 0.85));
      // Chromium can defer native scroll events indefinitely in background
      // tabs. Notify the virtual list of the new position before reading it.
      scroll.dispatchEvent(new Event('scroll'));
    });
  }
  if (!found.size || (expected && found.size < expected)) return { error: 'The list was incomplete. Compare again or upload a SongbookPro export.' };
  return { group, songs: [...found.values()] };
}

export async function readSavedEditor(group, song) {
  const start = Date.now();
  while (Date.now() - start < 25000) {
    const area = document.querySelector('textarea');
    const title = document.querySelector('input#title')?.value.trim();
    const artist = document.querySelector('input#artist')?.value.trim() || '';
    const currentGroup = document.querySelector('button[aria-label="Profile menu"] h1')?.textContent.trim();
    const format = document.querySelector('[role="radio"][aria-checked="true"]')?.value;
    if (title && currentGroup && area && format) {
      if (location.pathname !== '/dashboard/songs/' + song.id + '/edit' || group !== currentGroup ||
        title !== song.title || artist !== song.artist) return { error: 'The song or group changed. Compare again.' };
      if (!['col', 'cpo'].includes(format) || document.querySelectorAll('textarea').length !== 1) break;
      const text = area.value;
      if (text.length > 100000) return { error: 'This chart is too large.' };
      if (text.trim()) return { ...song, text };
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return { error: 'No readable text chart. Check your Groups editor access.' };
}
