import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const globalStyles = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const eventDetail = readFileSync(new URL('../src/pages/EventDetail.tsx', import.meta.url), 'utf8');

assert.match(
  globalStyles,
  /:is\(button, a\[href\], \[role="button"\], \[role="tab"\][^}]+touch-action: manipulation;/s,
  'shared interactive controls should resolve taps without a browser gesture delay',
);

assert.doesNotMatch(
  eventDetail,
  /liveModeAudiencePickerIndex|title="Enter Live Mode"/,
  'Live Mode must not put a chooser in front of the chart',
);

assert.match(
  eventDetail,
  /const openServiceMode =[\s\S]*?setServiceModeIndex\(nextIndex\)/,
  'Live Mode should open the chart directly',
);
