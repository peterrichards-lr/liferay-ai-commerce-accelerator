const path = require('node:path');

/**
 * AICA and the SDK must load the same config-node.
 *
 * config-node caches every lookup, and AICA calls `clearCache()` when the LXC
 * config tree is rewritten (#1373). That only reaches the SDK's lookups if
 * both packages resolve to one copy. SDK v0.12.9 moved to config-node ^0.6.1
 * while AICA still asked for ^0.4.1, so yarn nested a second copy under the
 * SDK: AICA cleared its own cache, and the SDK's OAuth service kept the
 * address it had resolved first. See #1490.
 */
describe('config-node is shared with the SDK (#1490)', () => {
  test('AICA and the SDK resolve the same copy', () => {
    const sdkEntry = require.resolve('@liferay/accelerator-sdk');
    const fromSdk = require.resolve('@rotty3000/config-node', {
      paths: [path.dirname(sdkEntry)],
    });

    expect(fromSdk).toBe(require.resolve('@rotty3000/config-node'));
  });
});
