import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zusatzArgs } from '../src/checks/browser.js';

test('Zusätzliche Chrome-Parameter: Netzweg-Parameter werden verworfen, Rest bleibt', () => {
  const ein = ['--single-process', '--proxy-server=http://evil:8080', '--host-resolver-rules=MAP * 10.0.0.1',
    '--no-proxy-server', '--remote-debugging-port=9222', '--disable-gpu', '--host-rules=MAP * 127.0.0.1', 42, null];
  assert.deepEqual(zusatzArgs(ein), ['--single-process', '--disable-gpu']);
  assert.deepEqual(zusatzArgs(undefined), []);
  assert.deepEqual(zusatzArgs('--proxy-server=x'), []);
});
