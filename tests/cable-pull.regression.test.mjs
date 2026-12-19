// Regression tests for the cable pull tension calculator.
//
//   npm install          (dev-only: jsdom, esbuild, react, react-dom)
//   npm test
//
// Every case uses synthetic inputs. Expected values are hand calculations from the manufacturer's
// published equations (see reference() in helpers.mjs), not values taken from the calculator.
// "control" cases are expected to pass on every revision; the others pin a defect that was fixed.
//
// To run the same tests against another revision of the calculator:
//   CABLE_HTML=/path/to/old.html CABLE_JSX=/path/to/old.jsx npm test
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  HTML_PATH, JSX_PATH, openPage, loadJsx, mountComponent, shutdown, coreBlock, summaryOf, badgeOf, reference, near,
} from './helpers.mjs';

after(shutdown);

// The review case: three 500 MCM conductors in 4 in conduit, 80 ft before, 0 ft after, friction 0.35.
const BASE = {
  conductorSize: '500 MCM', conduitSize: '4"', numConductors: 3, frictionCoeff: 0.35,
  straightBefore: 80, straightAfter: 0, numBends: 1, bendRadius: 16, bendAngle: 90,
};
const pageWith = (values) => openPage().setMany({ ...BASE, ...values });

// calculateTension() takes the same values under slightly different names
const jsxArgs = (v) => ({
  conductorSize: v.conductorSize, conduitSize: v.conduitSize, numConductors: v.numConductors,
  straightLengthBefore: v.straightBefore, straightLengthAfter: v.straightAfter, numBends: v.numBends,
  bendRadius: v.bendRadius, bendAngle: v.bendAngle, frictionCoeff: v.frictionCoeff, incomingTension: v.incomingTension,
});
const LABELS = {
  conductorSize: 'Conductor size', conduitSize: 'Conduit size', numConductors: 'Number of conductors',
  frictionCoeff: 'Friction coefficient', incomingTension: 'Incoming tension at conduit entry',
  straightBefore: 'Straight run before bend', straightAfter: 'Straight run after bend',
  numBends: 'Number of bends', bendRadius: 'Bend radius', bendAngle: 'Bend angle',
};
const byLabel = (values) => Object.fromEntries(Object.entries(values).map(([k, v]) => [LABELS[k], v]));

// =============================================================================================
// HTML page, through the DOM, to the displayed decision
// =============================================================================================

test('control: a complete, in-range pull shows a decision with fill 15.3% and jam ratio 4.43', () => {
  const page = pageWith({});
  const text = page.text();
  assert.equal(summaryOf(text), 'PASS');
  assert.equal(badgeOf(text, 'Conduit fill'), 'PASS');
  near(page.calculate().fillPercent, 15.26, 0.01, 'fill % = 3 x (0.908 / 4.026)^2');
  near(page.calculate().jamRatio, 4.434, 0.001, 'D/d = 4.026 / 0.908');
  page.close();
});

test('control: two 600 MCM in 2-1/2 in conduit fails fill (33.3% against the 31% limit for two conductors)', () => {
  const page = pageWith({ conductorSize: '600 MCM', conduitSize: '2-1/2"', numConductors: 2 });
  assert.equal(badgeOf(page.text(), 'Conduit fill'), 'FAIL');
  assert.equal(summaryOf(page.text()), 'FAIL');
  near(page.calculate().fillPercent, 33.34, 0.01, 'fill %');
  page.close();
});

test('control: three 600 MCM in 3 in conduit is flagged for jamming (D/d = 3.04, inside 2.5 to 3.2)', () => {
  const page = pageWith({ conductorSize: '600 MCM', conduitSize: '3"' });
  assert.equal(badgeOf(page.text(), 'Jam ratio (D/d)'), 'FAIL');
  assert.equal(summaryOf(page.text()), 'FAIL');
  page.close();
});

test('missing bend radius with a bend is not a pass', () => {
  for (const radius of ['', 0]) {
    const page = pageWith({ bendRadius: radius });
    const text = page.text();
    assert.notEqual(summaryOf(text), 'PASS', `radius "${radius}": summary must not be ALL CHECKS PASS`);
    assert.notEqual(badgeOf(text, 'Sidewall bearing pressure'), 'PASS', `radius "${radius}": sidewall pressure must not show PASS`);
    assert.notEqual(page.calculate().swbpOk, true);
    page.close();
  }
});

test('missing friction coefficient or conductor count is not a pass', () => {
  for (const blank of [{ frictionCoeff: '' }, { numConductors: '' }, { straightBefore: '' }]) {
    const page = pageWith({ numBends: 3, ...blank });
    assert.notEqual(summaryOf(page.text()), 'PASS', `${JSON.stringify(blank)} must not be ALL CHECKS PASS`);
    assert.doesNotMatch(page.text(), /NaN/);
    page.close();
  }
});

test('non-integer conductor and bend counts are rejected, not evaluated against the wrong limit', () => {
  // 2.5 x 600 MCM in 2-1/2 in: 41.7% fill. Two conductors fail (31%) and three fail (40%); 2.5 must not pass at 53%.
  let page = pageWith({ conductorSize: '600 MCM', conduitSize: '2-1/2"', numConductors: 2.5 });
  assert.notEqual(summaryOf(page.text()), 'PASS', '2.5 conductors');
  assert.notEqual(badgeOf(page.text(), 'Conduit fill'), 'PASS', '2.5 conductors: fill');
  page.close();
  // 3.5 x 600 MCM in 3 in: three conductors are in the jam zone; 3.5 must not skip the check and pass.
  page = pageWith({ conductorSize: '600 MCM', conduitSize: '3"', numConductors: 3.5 });
  assert.notEqual(summaryOf(page.text()), 'PASS', '3.5 conductors');
  page.close();
  for (const bends of [0.5, 1.5, -1]) {
    page = pageWith({ numBends: bends });
    assert.notEqual(summaryOf(page.text()), 'PASS', `${bends} bends`);
    page.close();
  }
});

test('a negative bend angle is rejected instead of reducing the tension', () => {
  const page = pageWith({ bendAngle: -90 });
  assert.notEqual(summaryOf(page.text()), 'PASS');
  page.close();
});

test('zero bends: sidewall pressure is not applicable and does not change with the radius field', () => {
  const at16 = pageWith({ numBends: 0, bendRadius: 16 });
  const at8 = pageWith({ numBends: 0, bendRadius: 8 });
  assert.equal(at16.text(), at8.text(), 'with no bends the displayed results must not depend on the bend radius');
  assert.notEqual(badgeOf(at16.text(), 'Sidewall bearing pressure'), 'PASS', 'no PASS badge for a check that does not apply');
  assert.equal(at16.calculate().swbp, null);
  near(at16.calculate().totalTension, 274.99, 0.05, 'tension = 25 W + w mu W L = 122.4 + 152.59 lbs');
  at16.close(); at8.close();
});

test('one 90 degree bend: tension 507.1 lbs and cradled sidewall pressure 169.8 (R = 16 in) and 339.5 (R = 8 in) lbs/ft', () => {
  // W = 3 x 1.632 = 4.896 lbs/ft; D/d = 4.434 so cradled; w = 1 + (4/3)(0.908/3.118)^2 = 1.11307
  // T_in = 25 W = 122.4; straight = 1.11307 x 0.35 x 4.896 x 80 = 152.59; bend factor e^(1.11307 x 0.35 x pi/2) = 1.84401
  // T = 274.99 x 1.84401 = 507.08 lbs; SP = (3w - 2) T / (3R) = 1.33922 x 507.08 / (3 x 1.3333) = 169.77 lbs/ft
  const page = pageWith({});
  const r = page.calculate();
  near(r.totalTension, 507.08, 0.05, 'tension');
  near(r.swbp, 169.77, 0.05, 'sidewall pressure at R = 16 in');
  near(r.weightCorrectionFactor, 1.11307, 0.00001, 'weight correction factor');
  near(r.incomingTension, 122.4, 0.001, 'incoming tension');
  assert.match(page.text(), /507 lbs/);
  page.set('bendRadius', 8);
  near(page.calculate().swbp, 339.55, 0.05, 'sidewall pressure at R = 8 in');
  near(page.calculate().totalTension, 507.08, 0.05, 'tension does not depend on the radius');
  page.close();
});

test('zero initial segment: bends still multiply the incoming tension (was 0 lbs and a pass)', () => {
  // T = 122.4 x 1.84401^3 = 767.49 lbs after three bends, + 1.11307 x 0.35 x 4.896 x 100 = 190.74 over the last 100 ft
  const page = pageWith({ straightBefore: 0, numBends: 3, straightAfter: 100 });
  const r = page.calculate();
  near(r.totalTension, 958.23, 0.05, 'tension');
  near(r.swbp, 256.96, 0.05, 'sidewall pressure');
  page.close();
});

test('zero initial segment with zero incoming tension cannot be evaluated and is not a pass', () => {
  const page = pageWith({ straightBefore: 0, numBends: 5, bendRadius: 8, incomingTension: 0 });
  const text = page.text();
  assert.notEqual(summaryOf(text), 'PASS');
  assert.notEqual(badgeOf(text, 'Sidewall bearing pressure'), 'PASS');
  assert.notEqual(badgeOf(text, 'Maximum pulling tension'), 'PASS');
  page.close();
});

test('false pass on sidewall pressure: 20 ft, four 90 degree bends, R = 8 in gives 1243 lbs/ft against 1000', () => {
  // T = (122.4 + 1.11307 x 0.35 x 4.896 x 20) x 1.84401^4 = 160.55 x 11.5625 = 1856.3 lbs; SP = 1.33922 x 1856.3 / 2 = 1243.0
  const page = pageWith({ straightBefore: 20, numBends: 4, bendRadius: 8 });
  near(page.calculate().swbp, 1243.0, 0.1, 'sidewall pressure');
  assert.equal(badgeOf(page.text(), 'Sidewall bearing pressure'), 'FAIL');
  assert.equal(summaryOf(page.text()), 'FAIL');
  page.close();
});

test('more than three conductors: allowable tension carries the 0.8 factor', () => {
  // Southwire table values: 4 x 500 kcmil = 12,800 lbs; 4 x 6 AWG = 672 lbs; 6 x 500 kcmil = 19,200 lbs
  let page = pageWith({ numConductors: 4 });
  assert.equal(page.calculate().maxTension, 12800);
  assert.match(page.text(), /12,800 lbs/);
  page.set('numConductors', 6);
  assert.equal(page.calculate().maxTension, 19200);
  page.set('numConductors', 3);
  assert.equal(page.calculate().maxTension, 12000, 'control: three conductors are not reduced');
  page.close();
  // 4 x #6 AWG in 2 in conduit, 600 ft, four 90 degree bends: w = 1.4, T = 2689.8 lbs against 672 lbs
  page = pageWith({ conductorSize: '#6 AWG', conduitSize: '2"', numConductors: 4, straightBefore: 600, numBends: 4 });
  assert.equal(page.calculate().maxTension, 672);
  near(page.calculate().totalTension, 2689.75, 0.1, 'tension');
  assert.equal(badgeOf(page.text(), 'Maximum pulling tension'), 'FAIL');
  assert.equal(summaryOf(page.text()), 'FAIL');
  page.close();
});

test('single, triangular, dual and complex configurations follow their own factors', () => {
  const cases = [
    // [inputs, tension lbs, sidewall pressure lbs/ft, w]
    [{ conductorSize: '500 MCM', conduitSize: '2"', numConductors: 1 }, 149.89, 112.41, 1],
    [{ conductorSize: '600 MCM', conduitSize: '2-1/2"', numConductors: 3 }, 801.90, 415.42, 1.381467],
    [{ conductorSize: '600 MCM', conduitSize: '2-1/2"', numConductors: 2 }, 534.60, 400.95, 1.381467],
    [{ conductorSize: '500 MCM', conduitSize: '4"', numConductors: 4 }, 904.87, 678.65, 1.4],
  ];
  for (const [inputs, tension, sp, w] of cases) {
    const page = pageWith(inputs);
    const r = page.calculate();
    near(r.totalTension, tension, 0.05, `${JSON.stringify(inputs)} tension`);
    near(r.swbp, sp, 0.05, `${JSON.stringify(inputs)} sidewall pressure`);
    near(r.weightCorrectionFactor, w, 0.00001, `${JSON.stringify(inputs)} w`);
    page.close();
  }
});

test('jam ratio is only marked PASS or FAIL when it was evaluated (three conductors)', () => {
  const page = pageWith({ numConductors: 4 });
  assert.equal(badgeOf(page.text(), 'Jam ratio (D/d)'), 'N/A');
  page.close();
});

test('tension utilization label shows the true percentage above 100%', () => {
  // 3 x #6 AWG in 2 in, 1000 ft, four 90 degree bends: far above the 630 lbs limit on every revision
  const page = pageWith({ conductorSize: '#6 AWG', conduitSize: '2"', straightBefore: 1000, numBends: 4 });
  const r = page.calculate();
  const shown = Number((page.text().match(/Tension utilization\s*(\d+)%/) || [])[1]);
  assert.equal(shown, Math.round((r.totalTension / r.maxTension) * 100));
  assert.ok(shown > 100);
  page.close();
});

// =============================================================================================
// JSX calculateTension()
// =============================================================================================

test('JSX control: fill and jam ratio for the review case', async () => {
  const { calculateTension } = await loadJsx();
  const r = calculateTension(jsxArgs(BASE));
  near(r.fillPercent, 15.26, 0.01, 'fill %');
  near(r.jamRatio, 4.434, 0.001, 'D/d');
  assert.equal(r.fillOk, true);
});

test('JSX: missing or zero radius, zero start with no incoming tension, and non-integer counts are never a pass', async () => {
  const { calculateTension } = await loadJsx();
  const bad = [
    { bendRadius: '' }, { bendRadius: 0 },
    { straightBefore: 0, incomingTension: 0, numBends: 3 },
    { numConductors: 2.5 }, { numConductors: 3.5 }, { numConductors: 0 }, { numBends: 1.5 },
    { frictionCoeff: 0 }, { frictionCoeff: '' }, { bendAngle: -90 },
  ];
  for (const delta of bad) {
    const r = calculateTension(jsxArgs({ ...BASE, ...delta }));
    const anyPass = r.tensionOk === true && r.swbpOk === true && r.fillOk === true && r.jamRisk !== 'high';
    assert.equal(anyPass, false, `${JSON.stringify(delta)} must not evaluate to all checks passing`);
  }
});

test('JSX: numbers match the hand calculation', async () => {
  const { calculateTension } = await loadJsx();
  let r = calculateTension(jsxArgs(BASE));
  near(r.totalTension, 507.08, 0.05, 'tension');
  near(r.swbp, 169.77, 0.05, 'sidewall pressure');
  r = calculateTension(jsxArgs({ ...BASE, conductorSize: '600 MCM', numBends: 3 }));
  near(r.totalTension, 2239.90, 0.05, 'default page state: tension');
  near(r.swbp, 809.84, 0.05, 'default page state: sidewall pressure');
  r = calculateTension(jsxArgs({ ...BASE, numConductors: 4 }));
  assert.equal(r.maxTension, 12800);
});

// =============================================================================================
// HTML and JSX must stay the same calculator
// =============================================================================================

test('control: HTML calculate() and JSX calculateTension() agree on every field for a grid of inputs', async () => {
  const { calculateTension, CONDUCTORS, CONDUIT_SIZES } = await loadJsx();
  const page = openPage();
  const fields = ['totalTension', 'maxTension', 'tensionOk', 'swbp', 'swbpOk', 'jamRatio', 'jamRisk', 'fillPercent', 'necFillLimit', 'fillOk'];
  let compared = 0;
  for (const conductorSize of Object.keys(CONDUCTORS)) {
    for (const conduitSize of Object.keys(CONDUIT_SIZES)) {
      for (const numConductors of [1, 2, 3, 4, 6]) {
        for (const numBends of [0, 1, 3]) {
          for (const bendRadius of [8, 16]) {
            for (const [straightBefore, straightAfter] of [[80, 0], [0, 50]]) {
              const v = { ...BASE, conductorSize, conduitSize, numConductors, numBends, bendRadius, straightBefore, straightAfter };
              const a = page.poke(v).calculate();
              const b = calculateTension(jsxArgs(v));
              for (const f of fields) {
                const same = a[f] === b[f] || (typeof a[f] === 'number' && typeof b[f] === 'number' && Math.abs(a[f] - b[f]) <= 1e-9 * Math.max(1, Math.abs(a[f])));
                assert.ok(same, `${f} differs for ${JSON.stringify(v)}: html=${a[f]} jsx=${b[f]}`);
              }
              compared++;
            }
          }
        }
      }
    }
  }
  assert.equal(compared, 17 * 7 * 5 * 3 * 2 * 2);
  page.close();
});

test('the shared calculation block is identical in the HTML and JSX files', () => {
  const html = coreBlock(HTML_PATH);
  const jsx = coreBlock(JSX_PATH);
  assert.ok(html && jsx, 'both files must contain the block between "// ==== CALC CORE" and "// ==== END CALC CORE ===="');
  assert.equal(html, jsx);
});

test('the calculator agrees with the independent reference for every valid size, count and bend combination', async () => {
  const { calculateTension, CONDUCTORS, CONDUIT_SIZES } = await loadJsx();
  let checked = 0;
  for (const [conductorSize, c] of Object.entries(CONDUCTORS)) {
    for (const [conduitSize, p] of Object.entries(CONDUIT_SIZES)) {
      for (const n of [1, 2, 3, 4, 5, 6]) {
        if ((n === 2 || n === 3) && c.od / (p.id - c.od) >= 1) continue; // does not fit; reported as invalid
        for (const bends of [0, 1, 2, 4]) {
          const v = { ...BASE, conductorSize, conduitSize, numConductors: n, numBends: bends, straightBefore: 60, straightAfter: 40, bendRadius: 24 };
          const r = calculateTension(jsxArgs(v));
          const e = reference({ weightPerFt: c.weight, tensionPerConductor: c.maxTensionPerConductor, n, d: c.od, D: p.id,
            lengthBefore: 60, lengthAfter: 40, mu: 0.35, bends, angleDeg: 90, radiusIn: 24 });
          near(r.totalTension, e.tension, 1e-6 * Math.max(1, e.tension), `tension ${conductorSize} ${conduitSize} n=${n} bends=${bends}`);
          if (bends === 0) assert.equal(r.swbp, null);
          else near(r.swbp, e.sp, 1e-6 * Math.max(1, e.sp), `sidewall pressure ${conductorSize} ${conduitSize} n=${n} bends=${bends}`);
          near(r.maxTension, e.allowable, 0.5, `allowable tension ${conductorSize} n=${n}`);
          checked++;
        }
      }
    }
  }
  assert.ok(checked > 2000);
});

// =============================================================================================
// JSX component rendered with React, through its inputs, to the displayed decision
// =============================================================================================

test('JSX component control: default state renders a decision', async () => {
  const ui = await mountComponent();
  assert.match(ui.text(), /ALL CHECKS PASS|CHECK FAILURES/);
  assert.match(ui.text(), /Limit: 14,400 lbs \(3× 600 MCM/);
  await ui.unmount();
});

test('JSX component: a cleared bend radius is not a pass', async () => {
  const ui = await mountComponent();
  await ui.setMany(byLabel({ conductorSize: '500 MCM', numBends: 1, bendRadius: '' }));
  assert.notEqual(summaryOf(ui.text()), 'PASS');
  assert.notEqual(badgeOf(ui.text(), 'Sidewall bearing pressure'), 'PASS');
  await ui.unmount();
});

test('JSX component: zero initial segment shows 767 lbs after three bends, not 0 lbs', async () => {
  const ui = await mountComponent();
  await ui.setMany(byLabel({ conductorSize: '500 MCM', straightBefore: 0, numBends: 3 }));
  assert.match(ui.text(), /Maximum pulling tension.*?767\s*lbs/);
  await ui.unmount();
});

test('JSX component: 2.5 conductors and a cleared conductor count are not a pass', async () => {
  for (const n of [2.5, '']) {
    const ui = await mountComponent();
    await ui.setMany(byLabel({ conduitSize: '2-1/2"', numConductors: n, numBends: 1 }));
    assert.notEqual(summaryOf(ui.text()), 'PASS', `numConductors "${n}"`);
    assert.doesNotMatch(ui.text(), /NaN/);
    await ui.unmount();
  }
});

test('JSX component: zero bends shows sidewall pressure as N/A', async () => {
  const ui = await mountComponent();
  await ui.setMany(byLabel({ numBends: 0 }));
  assert.equal(badgeOf(ui.text(), 'Sidewall bearing pressure'), 'N/A');
  await ui.unmount();
});
