# Cable Pull Tension Calculator

A free, open-source cable pulling tension calculator for electrical conduit installations. Checks pulling tension, sidewall bearing pressure (SWBP), conduit fill percentage, and jam ratio per NEC Chapter 9 and the capstan (belt friction) equation.

Built by [Oasis Engineering LLC](https://oasisengineering.com) — a structural and wind engineering firm based in Tampa, FL.

**Live tool:** [windcalculations.com](https://windcalculations.com)

---

## What it does

Given a conduit route geometry and conductor specifications, this calculator determines whether a cable pull is feasible without exceeding manufacturer tension limits, sidewall bearing pressure thresholds, NEC conduit fill requirements, or entering the jam ratio danger zone.

### Inputs

- **Conductor size** — #6 AWG through 1000 MCM (XHHW-2 copper)
- **Conduit size** — 2" through 6" rigid metal conduit (RMC) trade sizes
- **Number of conductors** — 1 to 6
- **Friction coefficient** — default 0.35 (wire pulling lubricant on steel conduit)
- **Incoming tension** — reel or back tension at the conduit entry (lbs); blank uses 25 × total cable weight per foot
- **Straight run lengths** — before and after bend section (ft)
- **Bend geometry** — number of bends, bend radius (in), bend angle (degrees)

### Outputs

| Check | Method | Typical Limit |
|---|---|---|
| **Pulling tension** | Capstan equation with incoming tension + weight correction | Per-conductor max × count (× 0.8 for more than 3 conductors) |
| **Sidewall bearing pressure** | At the last bend, by configuration: T/R, (3w−2)·T/(3R) cradled, w·T/(2R) triangular | 1,000 lbs/ft (Southwire building wire, 8 AWG and larger) |
| **Conduit fill** | NEC Chapter 9, Table 1 | 53% for 1, 31% for 2, 40% for 3+ conductors |
| **Jam ratio (D/d)** | Conduit ID / conductor OD | Danger zone 2.5–3.2 for 3 conductors |

Missing, blank and non-integer inputs are reported as input errors, and nothing is shown as a pass until they are fixed. With no bends, sidewall pressure is shown as not applicable.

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

#### 1. Incoming tension (reel drag)

The capstan equation multiplies incoming tension by an exponential. If T_in = 0 (no straight run before the bend), the entire bend friction is lost: `0 × e^(anything) = 0`. This is physically wrong — there's always back-tension from the cable reel.

**Implementation:** The incoming tension is an input. Left blank it defaults to `25 × totalWeight`, the Southwire approximation for a reel fed horizontally. It is added before any straight-run friction. If the tension entering the first bend is still zero (incoming tension entered as 0 and no straight run), the pull is reported as not evaluated instead of 0 lbs.

```
T = T_in + (totalWeight × straightRunBefore × μ_eff)        T_in = 25 × totalWeight by default
```

#### 2. Per-conductor tension limits

Maximum pulling tension depends on the number of conductors being pulled. A single 600 MCM copper conductor is limited to 4,800 lbs (0.008 lb/cmil). Three conductors pulled together are limited to 14,400 lbs total. Above three conductors the Southwire table applies a 0.8 factor: four 600 MCM conductors are limited to 15,360 lbs, not 19,200 lbs.

**Implementation:** `maxTensionPerConductor` is stored in the conductor data table. Total allowable tension = `maxTensionPerConductor × numConductors`, multiplied by 0.8 when `numConductors > 3`. This is the conductor limit only. The rating of the pulling eye, grip, rope and swivel is not checked.

#### 3. SWBP at the worst bend

In a multi-bend route, tension compounds through each successive bend. The sidewall bearing pressure at the *last* bend is always the worst case because it sees the highest accumulated tension.

**Implementation:** SWBP is calculated using the tension value *after* the capstan loop completes (all bends processed), *before* adding the trailing straight-run friction. The formula depends on the configuration:

```
1 conductor               SWBP = T_after_all_bends / bendRadius_ft
3 conductors, cradled     SWBP = (3·W_c − 2) × T_after_all_bends / (3 × bendRadius_ft)
3 conductors, triangular  SWBP = W_c × T_after_all_bends / (2 × bendRadius_ft)
2, or 4 or more           SWBP = T_after_all_bends / bendRadius_ft   (total tension, used as an upper bound)
```

Not at the first bend. Not averaged. At the last bend. With zero bends there is no sidewall pressure and the check is shown as not applicable. A missing or zero bend radius with one or more bends is an input error, not 0 lbs/ft.

#### 4. Weight correction factor (W_c)

Conductors pulled together wedge against each other and the conduit wall, increasing effective friction. The factor depends on the configuration, which for three conductors depends on D/d (conduit ID over conductor OD).

**Implementation:** Applied as a multiplier to the friction coefficient: `μ_eff = μ × W_c`, in the straight runs and in the bends.

```
1 conductor                           W_c = 1
3 conductors, cradled (D/d ≥ 2.5)     W_c = 1 + (4/3) × (d / (D − d))²
3 conductors, triangular (D/d < 2.5)  W_c = 1 / √(1 − (d / (D − d))²)
2 conductors                          the triangular factor
4 or more conductors                  W_c = 1.4
```

For three 500 MCM conductors in 4" conduit, W_c = 1.113.

---

## Conductor data

Values used by the calculator (Southwire SIMpull XHHW-2 copper, SPEC 10006, and RHW-2, SPEC 10010). Max tension is 0.008 lb/cmil. Published dimensions change between spec revisions, so check the current spec sheet for the cable actually being pulled:

| Size | OD (in) | Weight (lbs/ft) | Max tension per conductor (lbs) |
|---|---|---|---|
| #6 AWG | 0.274 | 0.097 | 210 |
| #4 AWG | 0.321 | 0.148 | 334 |
| #3 AWG | 0.348 | 0.184 | 421 |
| #2 AWG | 0.379 | 0.228 | 531 |
| #1 AWG | 0.435 | 0.291 | 670 |
| 1/0 AWG | 0.476 | 0.361 | 845 |
| 2/0 AWG | 0.520 | 0.450 | 1,065 |
| 3/0 AWG | 0.574 | 0.564 | 1,342 |
| 4/0 AWG | 0.630 | 0.707 | 1,693 |
| 250 MCM | 0.696 | 0.834 | 2,000 |
| 300 MCM | 0.732 | 0.992 | 2,400 |
| 350 MCM | 0.799 | 1.154 | 2,800 |
| 400 MCM | 0.848 | 1.317 | 3,200 |
| 500 MCM | 0.908 | 1.632 | 4,000 |
| 600 MCM | 1.008 | 1.964 | 4,800 |
| 750 MCM | 1.140 | 2.449 | 6,000 |
| 1000 MCM | 1.289 | 3.240 | 8,000 |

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
├── package.json                         # Development only: test tooling
├── tests/                               # Regression tests (npm install, then npm test)
└── README.md
```

The calculation block between `// ==== CALC CORE` and `// ==== END CALC CORE ====` is the same text in both files. Change both together; the tests fail if they differ.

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
- Other cable types or manufacturers (the 1,000 lbs/ft SWBP limit is Southwire's value for its building wire single conductors 8 AWG and larger)
- Pulling eye, grip, rope and swivel ratings (only the conductor tension limit is checked)
- Whether the bend radius entered is the inside or the centerline radius (the inside radius is smaller and gives a higher pressure)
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
- Southwire Power Cable Installation Guide (2005) — equations E-5 to E-7 and E-15 to E-22, Figures F-13 and F-16
- Southwire Installation and Application Guide for 600V Conductors (2007) — incoming tension, weight correction factor, sidewall pressure
- Southwire "Maximum Pulling Tension for Electrical Conductors" (Edition 2, Volume 2) and "Maximum Sidewall Pressure for Electrical Conductors" (Edition 9, Volume 2)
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
