/**
 * Load test: start the host half of dsh-server-metrics inside a real Cordis
 * Context the way the DSH loader starts bundle plugin rows, then exercise
 * the state route against this very machine.
 *
 * Run: node test/load.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { Context } from '/opt/dsh/node_modules/@deepseek-ai/cordis/lib/index.js';

const here = new URL('.', import.meta.url);

const root = new Context();
const registeredRoutes = [];
root.provide('connection', {
  fetch: {
    register: (route) => {
      registeredRoutes.push(route);
      return () => {};
    },
  },
});

const host = await import(new URL('../index.js', here));

let loadError = null;
const fiber = root.plugin(host, {});
try {
  await fiber.await();
} catch (error) {
  loadError = error;
}
assert.equal(loadError, null, `host plugin must load in real Cordis: ${loadError?.stack ?? ''}`);
assert.equal(registeredRoutes.length, 1, 'one route registered');
assert.equal(registeredRoutes[0].path, '/api/server-metrics/state');

const fetchState = () => registeredRoutes[0].fetch(new Request('http://x/api/server-metrics/state'));

// First call: instant double-sample path.
const first = await fetchState();
assert.equal(first.status, 200);
const state1 = await first.json();

assert.ok(Number.isFinite(state1.cpu.percent), 'cpu percent is a number');
assert.ok(state1.cpu.percent >= 0 && state1.cpu.percent <= 100, 'cpu percent within 0..100');
assert.ok(state1.cpu.cores >= 1, 'core count reported');

assert.ok(Number.isFinite(state1.memory.percent), 'memory percent is a number');
assert.ok(state1.memory.percent >= 0 && state1.memory.percent <= 100, 'memory percent within 0..100');
assert.ok(state1.memory.totalBytes > 0, 'memory total reported');
assert.ok(state1.memory.usedBytes >= 0 && state1.memory.usedBytes <= state1.memory.totalBytes, 'memory used within total');

assert.equal(state1.disk.path, '/workspace', 'default disk path');
if (state1.disk.unavailable !== true) {
  assert.ok(state1.disk.percent >= 0 && state1.disk.percent <= 100, 'disk percent within 0..100');
  assert.ok(state1.disk.totalBytes > 0, 'disk total reported');
  assert.ok(state1.disk.usedBytes >= 0 && state1.disk.usedBytes <= state1.disk.totalBytes, 'disk used within total');
}

assert.ok(!Number.isNaN(Date.parse(state1.sampledAt)), 'sampledAt is a date');

// Second call: delta path without the first-sample pause.
const second = await fetchState();
const state2 = await second.json();
assert.ok(Number.isFinite(state2.cpu.percent), 'second cpu reading is a number');
assert.ok(state2.cpu.percent >= 0 && state2.cpu.percent <= 100, 'second cpu reading within 0..100');

// Custom config: another disk path is honored, a bogus one degrades gently.
const root2 = new Context();
const routes2 = [];
root2.provide('connection', { fetch: { register: (route) => { routes2.push(route); return () => {}; } } });
const fiber2 = root2.plugin(host, { diskPath: '/tmp' });
await fiber2.await();
const tmpState = await (await routes2[0].fetch(new Request('http://x/api/server-metrics/state'))).json();
assert.equal(tmpState.disk.path, '/tmp', 'configured path reported');
assert.notEqual(tmpState.disk.unavailable, true, '/tmp is readable here');

const root3 = new Context();
const routes3 = [];
root3.provide('connection', { fetch: { register: (route) => { routes3.push(route); return () => {}; } } });
const fiber3 = root3.plugin(host, { diskPath: '/no/such/directory/anywhere' });
await fiber3.await();
const missingState = await (await routes3[0].fetch(new Request('http://x/api/server-metrics/state'))).json();
assert.equal(missingState.disk.unavailable, true, 'missing path degrades to unavailable');
assert.equal(missingState.disk.percent, 0);
assert.equal(missingState.disk.path, '/no/such/directory/anywhere');

console.log('load test passed');
