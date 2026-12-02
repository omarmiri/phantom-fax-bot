// Quick verification test for inbox storage
// This is a minimal test - full testing requires a browser environment with IndexedDB

import { test } from 'node:test';
import assert from 'node:assert';

test('inbox module exports expected functions', async () => {
  // This test just verifies the module structure
  // Real IndexedDB testing requires a browser or jsdom environment
  
  const inboxModule = await import('../src/storage/inbox.js');
  
  assert.ok(typeof inboxModule.addPage === 'function', 'addPage should be exported');
  assert.ok(typeof inboxModule.listPages === 'function', 'listPages should be exported');
  assert.ok(typeof inboxModule.deletePage === 'function', 'deletePage should be exported');
});
