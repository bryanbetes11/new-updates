import assert from 'node:assert/strict';
import { getEventDetailTabs } from '../src/lib/eventDetailTabs';

const disabled = { setlist_required: false };
const enabled = { setlist_required: true };

for (const requested of [null, 'setlist', 'revision', 'unknown', 'team']) {
  const view = getEventDetailTabs(disabled, null, requested);
  assert.deepEqual(view.tabs, ['team', 'attendance']);
  assert.equal(view.activeEventTab, 'team');
  assert.equal(view.showSetlistDetails, false);
}
assert.equal(getEventDetailTabs(disabled, null, 'attendance').activeEventTab, 'attendance');
assert.equal(getEventDetailTabs(enabled, disabled, 'setlist').showSetlistDetails, false);
assert.equal(getEventDetailTabs(disabled, enabled, 'setlist').showSetlistDetails, false);
assert.equal(getEventDetailTabs(null, null, 'setlist').showSetlistDetails, false);
for (const event of [enabled, {}]) {
  assert.deepEqual(getEventDetailTabs(event, null, null).tabs, ['setlist', 'team', 'attendance']);
  assert.equal(getEventDetailTabs(event, null, 'revision').activeEventTab, 'setlist');
  assert.equal(getEventDetailTabs(event, null, 'team').activeEventTab, 'team');
  assert.equal(getEventDetailTabs(event, enabled, 'attendance').activeEventTab, 'attendance');
}
