import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(resolve(process.cwd(), 'src/components/Modal.tsx'), 'utf8');

assert.match(source, /instantOpen = true/, 'standard dialogs must open immediately without requiring each caller to opt in');

assert.match(
  source,
  /const shouldRender = open \|\| visible;/,
  'an opening modal must render from the open prop without waiting for mirrored state',
);

assert.match(
  source,
  /if \(!shouldRender\) return null;/,
  'the portal render guard must use the immediate open-or-visible state',
);

assert.doesNotMatch(
  source,
  /if \(!visible\) return null;/,
  'the modal must not wait for an effect to copy open into visible before mounting',
);

assert.match(
  source,
  /const backdropClass = closing \? 'animate-fade-out' : instantOpen \? '' : 'animate-fade-in'/,
  'instant-opening dialogs must skip the backdrop entrance animation',
);

assert.match(
  source,
  /useGlassOrigin\(dialogRef, frameless \|\| !shouldRender \? undefined : closing \? 'closing' : 'open'/,
  'dialogs start motion on the opening commit and leave frameless search in control of its own motion',
);

const css = readFileSync(resolve(process.cwd(), 'src/components/GlassModal.css'), 'utf8');
const entrance = css.slice(css.indexOf('@keyframes ss-dialog-in'), css.indexOf('@keyframes ss-dialog-out'));
assert.match(entrance, /scale: 1\.0/, 'the entrance should spring just beyond its resting size');
assert.doesNotMatch(entrance, /opacity/, 'instant-opening content must be visible on the first frame');
assert.match(css, /prefers-reduced-motion: no-preference/, 'motion must respect reduced motion');

assert.match(
  source,
  /const preserveCapturedLock = hasNonModalScrollLock\(\);/,
  'a closing modal must not restore a stale scroll lock after its original owner closes',
);

assert.match(
  source,
  /root\.style\.overflow = preserveCapturedLock \? snapshot\?\.htmlOverflow \|\| '' : '';/,
  'ownerless modal snapshots must release the document scroll lock',
);
