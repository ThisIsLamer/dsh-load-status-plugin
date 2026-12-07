/**
 * Smoke test for the browser half of dsh-server-metrics: loads the client
 * bundle against stubs, applies it to a fake slots ctx, and renders the
 * footer entry with a miniature hooks-capable React — three full-width
 * meter sections (icon, progress bar, percentage), tooltips, repaint on
 * later polls, rail mode, and failure tolerance.
 *
 * Run: node test/smoke.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const source = await readFile(new URL('../client.js', here), 'utf8');

// ---------------------------------------------------------------------------
// Minimal DOM stubs (style tag, baseURI)
// ---------------------------------------------------------------------------

const makeElement = (tag) => ({
  tagName: tag,
  children: [],
  style: {},
  attributes: {},
  className: '',
  textContent: '',
  parentElement: null,
  setAttribute(name, value) { this.attributes[name] = String(value); },
  getAttribute(name) { return this.attributes[name]; },
  append(...nodes) {
    for (const node of nodes) {
      if (node === null || node === undefined) continue;
      if (typeof node === 'string') { this.textContent += node; continue; }
      node.parentElement = this;
      this.children.push(node);
    }
  },
  contains(node) {
    let current = node;
    while (current !== null && current !== undefined) {
      if (current === this) return true;
      current = current.parentElement;
    }
    return false;
  },
  remove() {
    if (this.parentElement !== null) {
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
      this.parentElement = null;
    }
  },
});

const windowStub = { addEventListener: () => {}, removeEventListener: () => {} };
const documentListeners = [];
const documentStub = {
  baseURI: 'http://test/',
  createElement: (tag) => makeElement(tag),
  createElementNS: (_ns, tag) => makeElement(tag),
  head: { append() {} },
  addEventListener: (type, fn) => { documentListeners.push({ type, fn }); },
  removeEventListener: (type, fn) => {
    const index = documentListeners.findIndex((entry) => entry.type === type && entry.fn === fn);
    if (index >= 0) documentListeners.splice(index, 1);
  },
};
/** Fire a document-level event at `target`, as a tap elsewhere on the page would. */
const fireDocument = (type, target) => {
  for (const entry of [...documentListeners]) if (entry.type === type) entry.fn({ target });
};
globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });

let currentSample;
globalThis.window = windowStub;
globalThis.document = documentStub;
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => currentSample });
const pollTicks = [];
globalThis.setInterval = (fn) => { pollTicks.push(fn); return pollTicks.length; };
globalThis.clearInterval = () => {};
const tickPolls = async () => {
  for (const tick of [...pollTicks]) tick();
  await new Promise((resolve) => setTimeout(resolve, 5));
};

// ---------------------------------------------------------------------------
// Miniature hooks-capable React
// ---------------------------------------------------------------------------

function createMiniReact() {
  let instance = null;
  let hookIndex = 0;
  let dirty = false;
  const instances = new Map();
  const flatten = (children) => children.flat(3).filter((child) => child !== null && child !== undefined && child !== false && child !== true);

  function renderNode(node, path) {
    if (Array.isArray(node)) {
      const out = [];
      for (let index = 0; index < node.length; index++) {
        const rendered = renderNode(node[index], `${path}.${index}`);
        if (rendered !== null) out.push(rendered);
      }
      return out;
    }
    if (node === null || node === undefined || node === false || node === true) return null;
    if (typeof node === 'string' || typeof node === 'number') return node; // kept as text content
    if (typeof node.type === 'function') {
      const key = `${path}:${node.type.name || 'anon'}`;
      const prior = instances.get(key) ?? { states: [], effects: [], refs: [], callbacks: [] };
      instances.set(key, prior);
      const outer = instance; const outerIndex = hookIndex;
      instance = prior; hookIndex = 0;
      const output = node.type({ ...node.props, children: node.children.length === 1 ? node.children[0] : node.children });
      instance = outer; hookIndex = outerIndex;
      return renderNode(output, key);
    }
    // Host element: a DOM stub carrying the React props for assertions.
    const dom = documentStub.createElement(typeof node.type === 'string' ? node.type : 'anon');
    dom.className = node.props.className ?? dom.className;
    dom.props = node.props;
    for (let index = 0; index < node.children.length; index++) {
      const rendered = renderNode(node.children[index], `${path}.${index}`);
      if (rendered !== null) dom.append(rendered);
    }
    return dom;
  }

  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: flatten(children) }),
    useState: (init) => {
      const slot = instance.states[hookIndex] ?? { value: typeof init === 'function' ? init() : init };
      instance.states[hookIndex] = slot;
      hookIndex += 1;
      return [slot.value, (next) => {
        const value = typeof next === 'function' ? next(slot.value) : next;
        if (value !== slot.value) { slot.value = value; dirty = true; }
      }];
    },
    useEffect: (effect, deps) => {
      const slot = instance.effects[hookIndex] ?? { ran: false, prevDeps: undefined };
      instance.effects[hookIndex] = slot;
      slot.pendingEffect = effect;
      slot.pendingDeps = deps;
      hookIndex += 1;
    },
    useCallback: (fn, deps) => {
      const slot = instance.callbacks[hookIndex] ?? { fn, deps };
      if (slot.deps !== undefined && deps !== undefined && (slot.deps.length !== deps.length || deps.some((value, index) => value !== slot.deps[index]))) {
        slot.fn = fn;
        slot.deps = deps;
      }
      instance.callbacks[hookIndex] = slot;
      hookIndex += 1;
      return slot.fn;
    },
    useRef: (value) => {
      const slot = instance.refs[hookIndex] ?? { current: value };
      instance.refs[hookIndex] = slot;
      hookIndex += 1;
      return slot;
    },
  };

  async function renderLoop(rootElement, rounds = 12) {
    let tree = null;
    for (let round = 0; round < rounds; round++) {
      dirty = false;
      tree = renderNode(rootElement, 'root');
      for (const [, inst] of instances) {
        for (const slot of inst.effects) {
          if (slot?.pendingEffect === undefined) continue;
          const deps = slot.pendingDeps;
          const changed = !slot.ran || (deps !== undefined
            && (slot.prevDeps === undefined || deps.length !== slot.prevDeps.length
              || deps.some((value, index) => value !== slot.prevDeps[index])));
          if (changed) {
            slot.ran = true;
            slot.prevDeps = deps;
            const effect = slot.pendingEffect;
            await effect();
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!dirty) break;
    }
    return tree;
  }

  return { React, renderLoop };
}

const mini = createMiniReact();

// UI stubs: Tooltip passes children through; icons render a named marker.
const makeIcon = (name) => Object.defineProperty(
  (props) => ({ type: `icon:${name}`, props, children: [] }),
  'name', { value: name, configurable: true },
);
const uiStub = {
  Tooltip: Object.defineProperty(({ children }) => children, 'name', { value: 'Tooltip', configurable: true }),
  IconGaugeOutlineRegular: makeIcon('IconGaugeOutlineRegular'),
  IconDataOutlineRegular: makeIcon('IconDataOutlineRegular'),
  IconDatabaseOutlineRegular: makeIcon('IconDatabaseOutlineRegular'),
};

// ---------------------------------------------------------------------------
// Load the bundle and apply it
// ---------------------------------------------------------------------------

const loaderCalls = [];
windowStub.__ModuleLoader__ = { load: (entry) => loaderCalls.push(entry) };
new Function('window', 'document', 'globalThis', 'fetch', 'setInterval', 'clearInterval', source)(
  windowStub, documentStub, globalThis, globalThis.fetch, globalThis.setInterval, globalThis.clearInterval);
assert.equal(loaderCalls.length, 1, 'one module registered');
assert.equal(loaderCalls[0].id, 'dsh-server-metrics');
const exports_ = loaderCalls[0].factory((name) => {
  if (name === 'react') return mini.React;
  if (name === '@deepseek-ai/dsh-client-ui-primitives') return uiStub;
  throw new Error(`unexpected require: ${name}`);
});
assert.deepEqual(exports_.inject, ['slots', 'locale'], 'client injects slots and locale');

const localeDicts = [];
const registrations = [];
const fakeCtx = {
  effect: (fn) => { fn(); return () => {}; },
  locale: {
    register: (ns, dicts) => { localeDicts.push([ns, dicts]); return () => {}; },
    bind: (ns) => (key, params) => {
      const dict = localeDicts.find(([space]) => space === ns)?.[1] ?? {};
      const table = dict.ru ?? dict.en;
      const text = table[key] ?? key;
      return params === undefined ? text : Object.entries(params).reduce((acc, [name, value]) => acc.replaceAll(`{${name}}`, String(value)), text);
    },
  },
  slots: {
    inject: (name, factory) => { registrations.push({ name, entry: factory() }); return () => {}; },
    register: (options, component) => ({ options, component }),
  },
};
exports_.apply(fakeCtx);
assert.ok(localeDicts.some(([ns]) => ns === 'server-metrics'), 'locale registered');
assert.equal(registrations.length, 1, 'one footer registration');

const registration = registrations[0];
assert.equal(registration.name, 'sidebar.footer.action');
assert.equal(registration.entry.options.id, 'server-metrics');
const ServerMetrics = registration.entry.component;

// The slot's inject maps the sidebar's render props to `wide`.
const propsOf = registration.entry.options.inject;
assert.equal(propsOf({ wide: true }).wide, true);
assert.equal(propsOf({ wide: false }).wide, false);
assert.equal(propsOf(undefined).wide, true);

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------

const sample = (overrides = {}) => ({
  cpu: { percent: 37.5, cores: 12 },
  memory: { percent: 62.4, usedBytes: 10 * 2 ** 30, totalBytes: 16 * 2 ** 30 },
  disk: { percent: 90.2, usedBytes: 387 * 2 ** 30, totalBytes: 429 * 2 ** 30, path: '/workspace' },
  sampledAt: '2026-10-25T20:00:00Z',
  ...overrides,
});
currentSample = sample();

const find = (node, predicate, acc = []) => {
  if (node === null || node === undefined) return acc;
  if (Array.isArray(node)) { node.forEach((child) => find(child, predicate, acc)); return acc; }
  if (typeof node === 'string') return acc;
  if (predicate(node)) acc.push(node);
  (node.children ?? []).forEach((child) => find(child, predicate, acc));
  return acc;
};

const render = () => mini.React.createElement(ServerMetrics, propsOf({ wide: true }));
let tree = await mini.renderLoop(render());

const rows = find(tree, (node) => node.className === 'ssm-row');
assert.equal(rows.length, 1, 'one metrics row');

const metersOf = (root) => find(root, (node) => node.className === 'ssm-meter');
let meters = metersOf(tree);
assert.equal(meters.length, 3, 'three meters');
assert.equal(find(tree, (node) => node.className === 'ssm-gauge').length, 0, 'no ring gauges left');

const labelOf = (meter) => meter.props['aria-label'];
const valueOf = (meter) => meter.children.find((child) => child.className === 'ssm-value').textContent;
const iconWrapperOf = (meter) => meter.children.find((child) => child.className === 'ssm-icon');
const iconOf = (meter) => iconWrapperOf(meter).children[0].tagName;
const iconColorOf = (meter) => iconWrapperOf(meter).props.style.color;
const trackOf = (meter) => meter.children.find((child) => child.className === 'ssm-track');
const fillOf = (meter) => trackOf(meter).children[0];

assert.equal(valueOf(meters[0]), '38%', 'cpu percent text');
assert.equal(valueOf(meters[1]), '62%', 'memory percent text');
assert.equal(valueOf(meters[2]), '90%', 'disk percent text');

assert.equal(labelOf(meters[0]), 'ЦП — загрузка процессора 37.5% (ядер: 12)', 'cpu tooltip and aria');
assert.equal(labelOf(meters[1]), 'ОЗУ — память 62.4% (10.0 ГБ из 16.0 ГБ)', 'memory tooltip and aria');
assert.equal(labelOf(meters[2]), 'Диск — занято 90.2% (387 ГБ из 429 ГБ), путь: /workspace', 'disk tooltip and aria');

assert.equal(iconOf(meters[0]), 'icon:IconGaugeOutlineRegular', 'cpu icon');
assert.equal(iconOf(meters[1]), 'icon:IconDataOutlineRegular', 'memory icon');
assert.equal(iconOf(meters[2]), 'icon:IconDatabaseOutlineRegular', 'disk icon');

assert.equal(fillOf(meters[0]).props.style.width, '37.5%', 'cpu bar width follows the exact percentage');
assert.equal(fillOf(meters[2]).props.style.width, '90.2%', 'disk bar width follows the exact percentage');
assert.equal(fillOf(meters[2]).props.style.background, 'var(--ssm-red)', 'high load bar is red');
assert.equal(fillOf(meters[0]).props.style.background, 'var(--ssm-green)', 'moderate load bar is green');
assert.equal(iconColorOf(meters[2]), 'var(--ssm-red)', 'icon follows the load tone');
assert.equal(valueOf(meters[0]), '38%', 'percent text stays tabular right-aligned');

// A later poll repaints the gauges.
currentSample = sample({ cpu: { percent: 91.3, cores: 12 } });
await tickPolls();
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(valueOf(meters[0]), '91%', 'repaint on new state');
assert.equal(fillOf(meters[0]).props.style.background, 'var(--ssm-red)', 'color follows the new load');

// A failing route keeps the last readings.
globalThis.fetch = async () => ({ ok: false, status: 500 });
await tickPolls();
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(valueOf(meters[0]), '91%', 'failed poll keeps last readings');
assert.equal(meters.length, 3, 'meters survive a failed poll');

// Rail mode renders nothing.
const railTree = await mini.renderLoop(mini.React.createElement(ServerMetrics, propsOf({ wide: false })));
assert.equal(railTree, null, 'rail mode renders nothing');

// The strip must stay in normal flow: compact on phones, never positioned.
const cssBlock = source.slice(source.indexOf('const CSS ='), source.indexOf('// ------', source.indexOf('const CSS =')));
assert.match(cssBlock, /\.ssm-row\{[^}]*flex:0 0 auto/, 'the strip does not shrink or grow');
assert.match(cssBlock, /@media \(max-width:520px\),\(max-height:760px\)/, 'compact mode for phones and short viewports');
assert.match(cssBlock, /@media \(max-height:640px\)/, 'hairline mode for very short screens');
assert.match(cssBlock, /\.ssm-meter\{position:relative/, 'the meter anchors its own bubble');
assert.match(cssBlock, /\.ssm-pop\{position:absolute;bottom:calc\(100% \+ 6px\)/, 'the bubble floats above its meter');
assert.doesNotMatch(cssBlock, /position:fixed/, 'never fixed-positioned');

// ---------------------------------------------------------------------------
// Tap/hover bubble: touch taps toggle it, a tap elsewhere dismisses it.
// ---------------------------------------------------------------------------

const pops = (root) => find(root, (node) => String(node.props?.className ?? '').startsWith('ssm-pop'));
const popText = (root) => pops(root).map((node) => node.textContent).join('|');

currentSample = sample();
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => currentSample });
await tickPolls();
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 0, 'no bubble before any interaction');

// Tap (touch) on the CPU meter opens its bubble.
meters[0].props.onPointerDown({ pointerType: 'touch', preventDefault() {} });
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 1, 'tap opens one bubble');
assert.equal(popText(tree), 'ЦП — загрузка процессора 37.5% (ядер: 12)', 'bubble carries the CPU details');
assert.equal(pops(tree)[0].props.className, 'ssm-pop ssm-pop0', 'first meter anchors left');

// A second tap closes it.
meters[0].props.onPointerDown({ pointerType: 'touch', preventDefault() {} });
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 0, 'second tap closes the bubble');

// Tap on the disk meter, then a tap outside the strip, dismisses it.
meters[2].props.onPointerDown({ pointerType: 'touch', preventDefault() {} });
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 1, 'disk bubble opens');
assert.equal(pops(tree)[0].props.className, 'ssm-pop ssm-pop2', 'last meter anchors right');
assert.match(popText(tree), /Диск — занято 90\.2%/, 'disk details shown');
const outside = makeElement('div');
fireDocument('pointerdown', outside);
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 0, 'tap outside dismisses the bubble');

// Mouse hover still opens and closes the bubble.
meters = metersOf(tree);
meters[1].props.onPointerEnter();
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 1, 'hover opens the bubble');
assert.match(popText(tree), /ОЗУ — память 62\.4%/, 'memory details shown');
meters = metersOf(tree);
meters[1].props.onPointerLeave();
tree = await mini.renderLoop(render());
assert.equal(pops(tree).length, 0, 'leaving the meter closes the bubble');

// Escape closes an open bubble.
meters = metersOf(tree);
meters[0].props.onPointerDown({ pointerType: 'touch', preventDefault() {} });
tree = await mini.renderLoop(render());
meters = metersOf(tree);
assert.equal(pops(tree).length, 1, 'bubble reopened');
meters[0].props.onKeyDown({ key: 'Escape', preventDefault() {} });
tree = await mini.renderLoop(render());
assert.equal(pops(tree).length, 0, 'Escape closes the bubble');

console.log('client smoke test passed');
