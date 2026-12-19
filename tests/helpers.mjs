// Test helpers for the cable pull tension calculator (development only; nothing here ships to users).
//
// The files under test default to the copies in the repository root. To run the same tests against
// another revision (for example a checkout of the commit being reviewed), set:
//   CABLE_HTML=/path/to/cable-pull-tension-calculator.html
//   CABLE_JSX=/path/to/cable-pull-tension-calculator.jsx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import * as esbuild from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const HTML_PATH = path.resolve(process.env.CABLE_HTML || path.join(ROOT, 'cable-pull-tension-calculator.html'));
export const JSX_PATH = path.resolve(process.env.CABLE_JSX || path.join(ROOT, 'cable-pull-tension-calculator.jsx'));

export const CORE_START = '// ==== CALC CORE';
export const CORE_END = '// ==== END CALC CORE ====';

// The text of the shared calculation block in a source file, or null when the file has none.
export function coreBlock(file) {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf(CORE_START);
  const end = text.indexOf(CORE_END);
  if (start < 0 || end < 0) return null;
  return text.slice(start, end + CORE_END.length);
}

// ---------------------------------------------------------------------------------------------
// HTML page: the file is loaded into a real DOM (jsdom) and its own inline script runs unmodified.
// Inputs are set through the DOM exactly as a browser would deliver them (.value + input/change event).
export function openPage(file = HTML_PATH) {
  const dom = new JSDOM(fs.readFileSync(file, 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true });
  const { window } = dom;
  const doc = window.document;
  const page = {
    window,
    has: (id) => !!doc.getElementById(id),
    set(id, value) {
      const el = doc.getElementById(id);
      if (!el) return false; // this revision has no such input
      el.value = String(value);
      el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      return true;
    },
    setMany(values) { for (const [id, value] of Object.entries(values)) page.set(id, value); return page; },
    // value only, no event: for bulk comparisons through calculate()
    poke(values) { for (const [id, value] of Object.entries(values)) { const el = doc.getElementById(id); if (el) el.value = String(value); } return page; },
    calculate: () => window.calculate(),
    text: (id = 'resultsSection') => (doc.getElementById(id)?.textContent || '').replace(/\s+/g, ' ').trim(),
    close: () => window.close(),
  };
  return page;
}

// ---------------------------------------------------------------------------------------------
// JSX: transformed with esbuild so that the calculation function and the rendered component can
// both be exercised. Revisions without named exports get one appended at build time; the function
// bodies are never altered. React is loaded from node_modules, not bundled.
let bundlePromise = null;
export function loadJsx(file = JSX_PATH) {
  if (bundlePromise) return bundlePromise;
  bundlePromise = (async () => {
    let source = fs.readFileSync(file, 'utf8');
    if (!/export\s*\{[^}]*\bcalculateTension\b/.test(source)) {
      source += '\nexport { calculateTension, CONDUCTORS, CONDUIT_SIZES };\n';
    }
    const out = await esbuild.transform(source, { loader: 'jsx', format: 'esm', jsx: 'automatic' });
    // The transformed module imports react, so it has to sit where Node can resolve it.
    const cache = path.join(ROOT, 'node_modules', '.cache', 'cable-pull-tests');
    fs.mkdirSync(cache, { recursive: true });
    const outfile = path.join(cache, `component-${process.pid}.mjs`);
    fs.writeFileSync(outfile, out.code);
    process.on('exit', () => fs.rmSync(outfile, { force: true }));
    // react-dom looks for a DOM when it is first evaluated
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { pretendToBeVisual: true });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const component = await import(pathToFileURL(outfile).href);
    const { act, createElement } = await import('react');
    const { createRoot } = await import('react-dom/client');
    return {
      Component: component.default,
      calculateTension: component.calculateTension,
      CONDUCTORS: component.CONDUCTORS,
      CONDUIT_SIZES: component.CONDUIT_SIZES,
      act, createElement, createRoot, window: dom.window,
    };
  })();
  return bundlePromise;
}

// Release the DOM used for React and the esbuild service so the test process can exit.
export async function shutdown() {
  if (bundlePromise) {
    const { window } = await bundlePromise.catch(() => ({}));
    if (window) window.close();
  }
  await esbuild.stop();
}

// Mount the component and drive its inputs by their visible labels.
export async function mountComponent() {
  const { Component, createRoot, act, createElement, window } = await loadJsx();
  const container = window.document.createElement('div');
  window.document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(Component)); });
  const field = (label) => {
    const el = [...container.querySelectorAll('label')].find((l) => l.textContent.trim().toLowerCase() === label.toLowerCase());
    return el ? el.parentElement.querySelector('input,select') : null;
  };
  const ui = {
    has: (label) => !!field(label),
    async set(label, value) {
      const el = field(label);
      if (!el) return false; // this revision has no such input
      const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
      const setValue = Object.getOwnPropertyDescriptor(proto, 'value').set;
      await act(async () => {
        setValue.call(el, String(value));
        el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      });
      return true;
    },
    async setMany(values) { for (const [label, value] of Object.entries(values)) await ui.set(label, value); return ui; },
    text: () => container.textContent.replace(/\s+/g, ' ').trim(),
    async unmount() { await act(async () => root.unmount()); container.remove(); },
  };
  return ui;
}

// ---------------------------------------------------------------------------------------------
// Reading the displayed decision
export function summaryOf(text) {
  if (/ALL CHECKS PASS/.test(text)) return 'PASS';
  if (/CHECK FAILURES/.test(text)) return 'FAIL';
  if (/NOT EVALUATED/.test(text)) return 'NOT EVALUATED';
  return 'NONE';
}

// The first badge shown after a row label: 'PASS', 'FAIL', 'N/A', or null when the row is absent.
export function badgeOf(text, rowLabel) {
  const at = text.indexOf(rowLabel);
  if (at < 0) return null;
  const m = text.slice(at + rowLabel.length).match(/✓\s*PASS|✗\s*FAIL|N\/A/);
  if (!m) return null;
  return m[0].includes('PASS') ? 'PASS' : m[0].includes('FAIL') ? 'FAIL' : 'N/A';
}

// ---------------------------------------------------------------------------------------------
// Independent reference, written from the manufacturer's published equations and not from the
// calculator's code. Units: lbs, ft, in, lbs/ft.
//   Southwire Power Cable Installation Guide (2005): E-5, E-6, E-7, E-15, E-16 to E-19, E-20 to E-22, Figure F-13
//   Southwire Installation and Application Guide for 600V Conductors (2007), p. 13: T_in = 25 * W
//   Southwire "Maximum Pulling Tension for Electrical Conductors", Edition 2, Volume 2: x 0.8 when n > 3
export function reference({ weightPerFt, tensionPerConductor, n, d, D, lengthBefore, lengthAfter, mu, bends, angleDeg, radiusIn, incoming }) {
  const W = weightPerFt * n;
  const x = d / (D - d);
  let w;
  let config;
  if (n === 1) { w = 1; config = 'single'; }
  else if (n === 2) { w = 1 / Math.sqrt(1 - x * x); config = 'dual'; }
  else if (n === 3 && D / d >= 2.5) { w = 1 + (4 / 3) * x * x; config = 'cradled'; }
  else if (n === 3) { w = 1 / Math.sqrt(1 - x * x); config = 'triangular'; }
  else { w = 1.4; config = 'complex'; }
  const tIn = incoming === undefined ? 25 * W : incoming;
  let T = tIn + w * mu * W * lengthBefore;
  for (let i = 0; i < bends; i++) T *= Math.exp(w * mu * (angleDeg * Math.PI) / 180);
  let sp = null;
  if (bends > 0) {
    const R = radiusIn / 12;
    if (config === 'cradled') sp = ((3 * w - 2) * T) / (3 * R);
    else if (config === 'triangular') sp = (w * T) / (2 * R);
    else sp = T / R; // exact for one conductor; upper bound for 2 and for 4 or more
  }
  T += w * mu * W * lengthAfter;
  return { W, w, config, tIn, tension: T, sp, allowable: tensionPerConductor * n * (n > 3 ? 0.8 : 1) };
}

export function near(actual, expected, tolerance, what) {
  if (!(typeof actual === 'number' && Math.abs(actual - expected) <= tolerance)) {
    throw new Error(`${what}: expected ${expected} ± ${tolerance}, got ${actual}`);
  }
}
