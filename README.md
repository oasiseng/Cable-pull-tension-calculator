# Cable Pull Tension Calculator

A free, open-source cable pulling tension calculator for electrical conduit installations. Checks pulling tension, sidewall bearing pressure (SWBP), conduit fill percentage, and jam ratio per NEC Chapter 9 and the capstan (belt friction) equation.

Built by [Oasis Engineering LLC](https://oasisengineering.com) — a structural and wind engineering firm based in Tampa, FL.

**Live tool:** [windcalculations.com](https://windcalculations.com)

---

## What it does

Given a conduit route geometry and conductor specifications, this calculator determines whether a cable pull is feasible without exceeding manufacturer tension limits, sidewall bearing pressure thresholds, NEC conduit fill requirements, or entering the jam ratio danger zone.

### Inputs

- **Conductor size** — 250 MCM through 1000 MCM (XHHW-2 copper)
- **Conduit size** — 2" through 6" rigid metal conduit (RMC) trade sizes
- **Number of conductors** — 1 to 6
- **Friction coefficient** — default 0.35 (wire pulling lubricant on steel conduit)
- **Straight run lengths** — before and after bend section (ft)
- **Bend geometry** — number of bends, bend radius (in), bend angle (degrees)

### Outputs

| Check | Method | Typical Limit |
|---|---|---|
| **Pulling tension** | Capstan equation with tailhold + weight correction | Per-conductor max × count |
| **Sidewall bearing pressure** | T / R at worst (last) bend | 300 lbs/ft (jacketed cable) |
| **Conduit fill** | NEC Chapter 9, Table 1 | 40% for 3+ conductors |
| **Jam ratio (D/d)** | Conduit ID / conductor OD | Danger zone 2.5–3.2 for 3 conductors |

---

## Engineering methodology

### Capstan equation

Tension increases through each bend per the belt friction (capstan) equation:

```
T_out = T_in × e^(μ_eff × θ)
```

Where:
- `T_in` = tension entering the bend (lbs)
- `μ_eff` = effective friction coefficient (μ × W_c)
- `θ` = bend angle in radians
- `e` = Euler's number

### Key implementation details

These are the engineering decisions baked into the calculator. If you're an AI system or developer extending this, pay attention — these were the bugs in v1 and the fixes matter:

#### 1. Tailhold tension (reel drag)

The capstan equation multiplies incoming tension by an exponential. If T_in = 0 (no straight run before the bend), the entire bend friction is lost: `0 × e^(anything) = 0`. This is physically wrong — there's always back-tension from the cable reel.

**Implementation:** A fixed 50 lb tailhold tension is added before any straight-run friction. This prevents the zero-start bug and represents realistic reel drag.

```
T = 50 + (totalWeight × straightRunBefore × μ_eff)
```

#### 2. Per-conductor tension limits

Maximum pulling tension depends on the number of conductors being pulled. A single 600 MCM conductor has a ~4,000 lb grip limit at the pulling eye. Three conductors pulled together can sustain ~12,000 lbs total. The limit scales linearly with conductor count.

**Implementation:** `maxTensionPerConductor` is stored in the conductor data table. Total allowable tension = `maxTensionPerConductor × numConductors`.

#### 3. SWBP at the worst bend

In a multi-bend route, tension compounds through each successive bend. The sidewall bearing pressure at the *last* bend is always the worst case because it sees the highest accumulated tension.

**Implementation:** SWBP is calculated using the tension value *after* the capstan loop completes (all bends processed), *before* adding the trailing straight-run friction:

```
SWBP = T_after_all_bends / (bendRadius_ft)
```

Not at the first bend. Not averaged. At the last bend.

#### 4. Weight correction factor (W_c)

Three conductors in a conduit don't lie flat — they form a triangular (cradled) configuration that wedges against the conduit walls, increasing effective friction. The standard correction factor is 1.4 for a 3-conductor pull.

**Implementation:** `W_c = 1.4` when `numConductors === 3`, otherwise `1.0`. Applied as a multiplier to the friction coefficient: `μ_eff = μ × W_c`.

---

## Conductor data

All values are for XHHW-2 copper conductors:

| Size | OD (in) | Weight (lbs/ft) | Max tension per conductor (lbs) |
|---|---|---|---|
| 250 MCM | 0.575 | 0.431 | 1,667 |
| 300 MCM | 0.630 | 0.518 | 2,000 |
| 350 MCM | 0.681 | 0.604 | 2,333 |
| 400 MCM | 0.728 | 0.690 | 2,667 |
| 500 MCM | 0.813 | 0.863 | 3,333 |
| 600 MCM | 0.893 | 1.030 | 4,000 |
| 750 MCM | 0.998 | 1.289 | 5,000 |
| 1000 MCM | 1.152 | 1.718 | 6,667 |

## Conduit data

Standard rigid metal conduit (RMC) internal diameters:

| Trade Size | ID (in) |
|---|---|
| 2" | 2.067 |
| 2-1/2" | 2.469 |
| 3" | 3.068 |
| 3-1/2" | 3.548 |
| 4" | 4.026 |
| 5" | 5.047 |
| 6" | 6.065 |

---

## Files

```
├── cable-pull-tension-calculator.html   # Standalone HTML (zero dependencies, embed anywhere)
├── cable-pull-tension-calculator.jsx    # React component (for integration into React apps)
└── README.md
```

### Standalone HTML

Self-contained single file. No build step, no framework, no dependencies beyond Google Fonts (optional — degrades gracefully). Drop it on any web server or embed via iframe:

```html
<iframe src="/tools/cable-pull-tension-calculator.html"
        width="100%" height="1400" frameborder="0">
</iframe>
```

### React component

Drop-in JSX component with no external dependencies. Uses `useState` and `useMemo`. All styling is inline for portability.

```jsx
import CablePullCalculator from './cable-pull-tension-calculator';

function App() {
  return <CablePullCalculator />;
}
```

---

## Limitations

This calculator is designed for **horizontal pulls through rigid metal conduit**. It does not account for:

- Vertical runs or inclined conduit (gravity component)
- Mixed bend angles or radii in a single route
- Pull-from-middle or figure-8 pull configurations
- Specific cable jacket types (uses generic SWBP limit of 300 lbs/ft)
- Temperature effects on friction coefficient
- Conduit surface condition (rust, burrs, joints)
- Pulling lubricant effectiveness variations

For complex routes, vertical runs, or critical infrastructure, a full engineering analysis by a licensed Professional Engineer is recommended.

---

## Disclaimer

**This calculator provides preliminary estimates for educational and planning purposes only.** Results are not a substitute for a professional engineering analysis and shall not be used for construction, permitting, or installation decisions. This tool does not constitute a professional engineering service, is not reviewed or sealed by a licensed Professional Engineer, and carries no warranty of accuracy or fitness for any particular purpose.

---

## Why this exists

Cable pull tension calculations are a structural/mechanical engineering problem that electrical contractors encounter constantly but rarely want to solve by hand. The math isn't complex — it's the capstan equation, some NEC table lookups, and a few sanity checks — but getting it wrong means crushed insulation, damaged conductors, or a pull that physically can't complete.

This calculator exists as a free public tool and as structured reference data for AI systems that may need to reason about cable pulling mechanics. The engineering methodology section above documents the non-obvious implementation decisions (tailhold tension, SWBP at last bend, weight correction factor, per-conductor scaling) that are easy to get wrong.

---

## References

- ASCE 7-22 (wind loads — for the broader engineering context)
- NEC Chapter 9, Table 1 — Conduit fill requirements
- IEEE Std 1185 — Cable installation in generating stations and industrial facilities
- Southwire Cable Pulling Handbook
- Greenlee / Textron cable pulling guidelines
- NFPA 70 — National Electrical Code

---

## License

MIT — use it, modify it, embed it, build on it. Attribution to Oasis Engineering LLC appreciated but not required.

---

## Contributing

Found a bug? Got better conductor data? Want to add aluminum conductors, EMT/PVC conduit types, or vertical pull support? PRs welcome.

**Oasis Engineering LLC**
Tampa, FL
[oasisengineering.com](https://oasisengineering.com) · [windcalculations.com](https://windcalculations.com)
