// Vercel only. Use the same built React app for the visitor page and for
// staff sign-in links. Share previews must also work without JavaScript.
import { readFile, writeFile, access } from 'node:fs/promises';
import assert from 'node:assert/strict';

const dist = new URL('../dist/', import.meta.url);
const index = new URL('index.html', dist);
const original = await readFile(index, 'utf8');
const host = 'https://wt.mcjcchurch.com';
const title = 'MCJC Worship Ministry | MCJC Church';
const description = 'Join us for Sunday worship at 9 AM in Caloocan. Get directions, see upcoming dates or ask about serving on the worship team.';
const image = '/worship/congregation-small.webp';
await access(new URL(image.slice(1), dist));

const fields = new Map([
  ['description', description],
  ['og:site_name', 'MCJC Church'], ['og:title', title], ['og:description', description], ['og:image', host + image],
  ['twitter:title', title], ['twitter:description', description], ['twitter:image', host + image],
]);
const updated = new Set();
const welcome = original.replace(/<meta (?:name|property)="([^"]+)" content="[^"]*"/g, (tag, field) => {
  if (!fields.has(field)) return tag;
  updated.add(field);
  return tag.slice(0, tag.indexOf('content="')) + 'content="' + fields.get(field) + '"';
}).replace('</head>', `  <meta property="og:url" content="${host}/" />
    <meta property="og:image:alt" content="A congregation singing together in worship" />
    <meta name="twitter:image:alt" content="A congregation singing together in worship" />
  </head>`).replace('<body>', `<body>
    <noscript><main style="max-width:34em;margin:10vh auto;padding:1rem;font:1.15rem/1.6 system-ui;color:#173429;background:#fffdfa">
      <h1>MCJC Worship</h1><p>Join us on Sundays at 9:00 AM at MCJC Church in Caloocan.</p>
      <a href="https://mcjcchurch.com/visit">Plan your visit</a> · <a href="https://mcjcchurch.com/events">Church calendar</a>
    </main></noscript>`);

assert.equal(updated.size, fields.size, 'Expected ServeSync social tags in the Vite shell');
assert.match(welcome, /<noscript>/);
assert.match(welcome, /property="og:url"/);
assert.equal(welcome.match(/<script[^>]*src=[^>]*>/g)?.join(), original.match(/<script[^>]*src=[^>]*>/g)?.join());
await writeFile(new URL('team.html', dist), original);
await writeFile(index, welcome);
console.log('Verified Worship preview tags and preserved the ServeSync team shell.');
