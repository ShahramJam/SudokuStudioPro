'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function makeElement(tag = 'div') {
  const classes = new Set();
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    value: '',
    textContent: '',
    innerHTML: '',
    hidden: false,
    disabled: false,
    tabIndex: -1,
    scrollLeft: 0,
    offsetLeft: 0,
    offsetWidth: 0,
    clientWidth: 100,
    style: {},
    dataset: {},
    children: [],
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return !!force;
      }
    },
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    appendChild(child) { el.children.push(child); return child; },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return makeElement(); },
    querySelectorAll() { return []; },
    closest() { return null; },
    contains() { return false; },
    focus() {},
    select() {}
  };
  return el;
}

const elements = new Map();
const getEl = id => {
  if (!elements.has(id)) {
    const el = makeElement();
    el.id = id;
    elements.set(id, el);
  }
  return elements.get(id);
};

const storage = new Map();
const sandbox = {
  console,
  Date,
  Math,
  Set,
  Map,
  Array,
  Object,
  JSON,
  Error,
  RegExp,
  Number,
  String,
  Boolean,
  Infinity,
  isNaN,
  parseInt,
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  localStorage: {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k)
  },
  navigator: {},
  window: {
    matchMedia: () => ({ matches: false }),
    addEventListener: () => {}
  },
  document: {
    hidden: false,
    activeElement: null,
    documentElement: makeElement('html'),
    body: makeElement('body'),
    getElementById: getEl,
    createElement: makeElement,
    querySelector: () => makeElement(),
    querySelectorAll: () => [],
    addEventListener: () => {},
    contains: () => true,
    execCommand: () => false
  }
};
sandbox.globalThis = sandbox;

const corePath = path.join(__dirname, '..', 'js', 'core.js');
const code = fs.readFileSync(corePath, 'utf8');
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'js/core.js' });

function isValidSolution(grid) {
  if (!Array.isArray(grid) || grid.length !== 81) return false;
  const check = vals => new Set(vals).size === 9 && vals.every(v => v >= 1 && v <= 9);
  for (let i = 0; i < 9; i++) {
    const row = grid.slice(i * 9, i * 9 + 9);
    const col = Array.from({ length: 9 }, (_, r) => grid[r * 9 + i]);
    const br = Math.floor(i / 3) * 3;
    const bc = (i % 3) * 3;
    const box = Array.from({ length: 9 }, (_, k) => grid[(br + Math.floor(k / 3)) * 9 + bc + (k % 3)]);
    if (!check(row) || !check(col) || !check(box)) return false;
  }
  return true;
}

// 1. PEERS / PEER_SETS integrity
const peers = vm.runInContext('PEERS', sandbox);
const peerSets = vm.runInContext('PEER_SETS', sandbox);
assert.strictEqual(peers.length, 81, 'PEERS should have 81 entries');
for (let i = 0; i < 81; i++) {
  assert.strictEqual(peers[i].length, 20, `Cell ${i} should have 20 peers`);
  assert.strictEqual(peerSets[i].size, 20, `Cell ${i} peer set should have 20 unique peers`);
  assert.ok(!peerSets[i].has(i), `Cell ${i} must not be its own peer`);
  for (const p of peers[i]) {
    assert.ok(peerSets[p].has(i), `Peer relation must be symmetric between ${i} and ${p}`);
  }
}

// 2. countSolutions & solveBacktrack
const sample = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const sampleArr = [...sample].map(Number);
assert.strictEqual(sandbox.countSolutions([...sampleArr], 2), 1, 'Classic puzzle must have 1 solution');

const solved = [...sampleArr];
assert.strictEqual(sandbox.solveBacktrack(solved), true, 'solveBacktrack must solve classic puzzle');
assert.ok(isValidSolution(solved), 'Solved classic grid must be valid');

const empty = Array(81).fill(0);
assert.strictEqual(sandbox.countSolutions([...empty], 2), 2, 'Empty grid must have >=2 solutions');

const invalid = [...sampleArr];
invalid[2] = 5; // duplicate 5 in row 0
assert.strictEqual(sandbox.countSolutions([...invalid], 2), 0, 'Conflicting grid must have 0 solutions');

// 3. generateOnce produces valid unique puzzle
const gen = sandbox.generateOnce('Easy');
assert.ok(isValidSolution(gen.solution), 'Generated solution must be valid');
assert.strictEqual(sandbox.countSolutions([...gen.puzzle], 2), 1, 'Generated puzzle must have a unique solution');
for (let i = 0; i < 81; i++) {
  if (gen.puzzle[i] !== 0) {
    assert.strictEqual(gen.puzzle[i], gen.solution[i], 'Given clues must match solution');
  }
}

// 4. generateDaily determinism
const dailyA = sandbox.generateDaily();
const dailyB = sandbox.generateDaily();
assert.deepStrictEqual(dailyA.puzzle, dailyB.puzzle, 'Daily puzzle must be deterministic');
assert.deepStrictEqual(dailyA.solution, dailyB.solution, 'Daily solution must be deterministic');
assert.ok(isValidSolution(dailyA.solution), 'Daily solution must be valid');

// 5. practicePosition & state isolation
const beforeState = JSON.stringify(vm.runInContext('({ board: state.board, notes: state.notes, solution: state.solution })', sandbox));
const practiceKeys = vm.runInContext('Object.keys(PRACTICE)', sandbox);
assert.ok(practiceKeys.length >= 10, 'PRACTICE should contain techniques');
const pos = sandbox.practicePosition(vm.runInContext(`PRACTICE[${JSON.stringify(practiceKeys[0])}][0]`, sandbox));
assert.ok(pos && pos.h && pos.h.technique, 'practicePosition should return a hint');
const afterState = JSON.stringify(vm.runInContext('({ board: state.board, notes: state.notes, solution: state.solution })', sandbox));
assert.strictEqual(afterState, beforeState, 'practicePosition must not mutate global state');

console.log('All smoke tests passed!');
