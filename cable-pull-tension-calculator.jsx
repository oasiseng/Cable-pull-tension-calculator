import { useState, useMemo } from "react";

// ==== CALC CORE: keep this block identical in cable-pull-tension-calculator.html and .jsx ====
// tests/cable-pull.regression.test.mjs fails if the two copies differ.
//
// Method, as published by the cable manufacturer the limits are taken from:
//   Straight section       T_out = w * mu * W * L + T_in       Southwire Power Cable Installation Guide (2005), E-7
//   Bend (approximation)   T_out = T_in * e^(w * mu * phi)     same guide, E-15
//   Weight correction w    1 conductor: 1
//                          3 cradled: 1 + (4/3) * (d / (D - d))^2
//                          3 triangular: 1 / sqrt(1 - (d / (D - d))^2)
//                          4 or more: 1.4; 2 conductors use the triangular factor      same guide, E-16 to E-19
//   Configuration          3 conductors are cradled when D/d >= 2.5, else triangular   same guide, Figure F-13
//   Incoming tension       T_in = 25 * W when fed off a reel horizontally
//                          Southwire Installation and Application Guide for 600V Conductors (2007), p. 13
//   Sidewall pressure      1 conductor: T / R; 3 cradled: (3w - 2) * T / (3R); 3 triangular: w * T / (2R)
//                          same guide, E-20 to E-22 (T = tension out of the bend, R = bend radius in feet)
//   Allowable tension      S * cmil * n, multiplied by 0.8 when n > 3
//                          Southwire "Maximum Pulling Tension for Electrical Conductors" (Edition 2, Volume 2)
//
// Conductor data: Southwire SIMpull XHHW-2 Copper (SPEC 10006) and RHW-2 (SPEC 10010).
// weight: lbs/ft per conductor. od: inches. maxTensionPerConductor: lbs (0.008 lb/cmil, copper).
const CONDUCTORS = {
  "#6 AWG":    { od: 0.274, weight: 0.097, maxTensionPerConductor: 210 },
  "#4 AWG":    { od: 0.321, weight: 0.148, maxTensionPerConductor: 334 },
  "#3 AWG":    { od: 0.348, weight: 0.184, maxTensionPerConductor: 421 },
  "#2 AWG":    { od: 0.379, weight: 0.228, maxTensionPerConductor: 531 },
  "#1 AWG":    { od: 0.435, weight: 0.291, maxTensionPerConductor: 670 },
  "1/0 AWG":   { od: 0.476, weight: 0.361, maxTensionPerConductor: 845 },
  "2/0 AWG":   { od: 0.520, weight: 0.450, maxTensionPerConductor: 1065 },
  "3/0 AWG":   { od: 0.574, weight: 0.564, maxTensionPerConductor: 1342 },
  "4/0 AWG":   { od: 0.630, weight: 0.707, maxTensionPerConductor: 1693 },
  "250 MCM":   { od: 0.696, weight: 0.834, maxTensionPerConductor: 2000 },
  "300 MCM":   { od: 0.732, weight: 0.992, maxTensionPerConductor: 2400 },
  "350 MCM":   { od: 0.799, weight: 1.154, maxTensionPerConductor: 2800 },
  "400 MCM":   { od: 0.848, weight: 1.317, maxTensionPerConductor: 3200 },
  "500 MCM":   { od: 0.908, weight: 1.632, maxTensionPerConductor: 4000 },
  "600 MCM":   { od: 1.008, weight: 1.964, maxTensionPerConductor: 4800 },
  "750 MCM":   { od: 1.140, weight: 2.449, maxTensionPerConductor: 6000 },
  "1000 MCM":  { od: 1.289, weight: 3.240, maxTensionPerConductor: 8000 },
};

const CONDUIT_SIZES = {
  '2"': { id: 2.067 },
  '2-1/2"': { id: 2.469 },
  '3"': { id: 3.068 },
  '3-1/2"': { id: 3.548 },
  '4"': { id: 4.026 },
  '5"': { id: 5.047 },
  '6"': { id: 6.065 },
};

const MIN_CONDUCTORS = 1;
const MAX_CONDUCTORS = 6;
const MAX_BENDS = 10;
const MAX_BEND_ANGLE_DEG = 360;
// Southwire's recommended maximum sidewall pressure for Southwire building wire, single conductors 8 AWG and
// larger (Edition 9, Volume 2). Every size in CONDUCTORS is 8 AWG or larger. Other cables and other
// manufacturers have different limits: this is not a generic value.
const SWBP_LIMIT_LBS_PER_FT = 1000;
const MULTI_CONDUCTOR_TENSION_FACTOR = 0.8; // applies when more than 3 conductors are pulled together
const CRADLED_MIN_RATIO = 2.5;              // D/d at or above which 3 conductors are cradled
const REEL_FEED_TENSION_FEET = 25;          // default T_in = 25 ft x total cable weight (lbs/ft)
const JAM_ZONE_MIN = 2.5;
const JAM_ZONE_MAX = 3.2;

// A blank field is "missing", never zero.
function toNumber(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return NaN;
  const text = value.trim();
  if (text === "") return NaN;
  return Number(text);
}

function isBlank(value) {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "");
}

function invalidPull(raw, errors) {
  return {
    valid: false,
    errors,
    summary: { state: "invalid", label: "INPUT REQUIRED - NOT EVALUATED" },
    conductorSize: raw.conductorSize,
    conduitSize: raw.conduitSize,
    numConductors: raw.numConductors,
    totalTension: null,
    maxTension: null,
    tensionOk: false,
    swbp: null,
    swbpApplicable: false,
    swbpLimit: SWBP_LIMIT_LBS_PER_FT,
    swbpOk: false,
    jamRatio: null,
    jamApplicable: false,
    jamRisk: "not evaluated",
    fillPercent: null,
    necFillLimit: null,
    fillOk: false,
    totalWeight: null,
    conductorOd: null,
    conduitId: null,
  };
}

// raw: { conductorSize, conduitSize, numConductors, frictionCoeff, incomingTension,
//        straightBefore, straightAfter, numBends, bendRadius, bendAngle }
// Numeric fields may be numbers or the raw text of an input. incomingTension blank = 25 x W.
function computeCablePull(raw) {
  const errors = [];
  const cond = CONDUCTORS[raw.conductorSize];
  const pipe = CONDUIT_SIZES[raw.conduitSize];
  if (!cond) errors.push("Select a conductor size.");
  if (!pipe) errors.push("Select a conduit size.");

  const n = toNumber(raw.numConductors);
  if (!Number.isInteger(n) || n < MIN_CONDUCTORS || n > MAX_CONDUCTORS) {
    errors.push("Number of conductors must be a whole number from " + MIN_CONDUCTORS + " to " + MAX_CONDUCTORS + ".");
  }
  const mu = toNumber(raw.frictionCoeff);
  if (!Number.isFinite(mu) || mu <= 0) errors.push("Friction coefficient is required and must be greater than 0.");
  const lengthBefore = toNumber(raw.straightBefore);
  if (!Number.isFinite(lengthBefore) || lengthBefore < 0) errors.push("Straight run before bend is required (0 ft or more).");
  const lengthAfter = toNumber(raw.straightAfter);
  if (!Number.isFinite(lengthAfter) || lengthAfter < 0) errors.push("Straight run after bend is required (0 ft or more).");
  const numBends = toNumber(raw.numBends);
  if (!Number.isInteger(numBends) || numBends < 0 || numBends > MAX_BENDS) {
    errors.push("Number of bends must be a whole number from 0 to " + MAX_BENDS + ".");
  }
  const hasBends = Number.isInteger(numBends) && numBends > 0;
  const bendAngle = toNumber(raw.bendAngle);
  const bendRadius = toNumber(raw.bendRadius);
  if (hasBends) {
    if (!Number.isFinite(bendAngle) || bendAngle <= 0 || bendAngle > MAX_BEND_ANGLE_DEG) {
      errors.push("Bend angle is required when there are bends (more than 0 and at most " + MAX_BEND_ANGLE_DEG + " degrees).");
    }
    if (!Number.isFinite(bendRadius) || bendRadius <= 0) {
      errors.push("Bend radius is required when there are bends (more than 0 in).");
    }
  }
  const incomingAuto = isBlank(raw.incomingTension);
  const incomingEntered = incomingAuto ? NaN : toNumber(raw.incomingTension);
  if (!incomingAuto && (!Number.isFinite(incomingEntered) || incomingEntered < 0)) {
    errors.push("Incoming tension must be 0 lbs or more (leave blank to use 25 x cable weight).");
  }
  if (errors.length > 0) return invalidPull(raw, errors);

  // Geometry and weight correction factor
  const sizeRatio = pipe.id / cond.od;                 // D/d
  const wedge = cond.od / (pipe.id - cond.od);         // d/(D - d)
  if ((n === 2 || n === 3) && !(wedge < 1)) {
    return invalidPull(raw, [n + " conductors of this size do not fit in this conduit (D/d = " + sizeRatio.toFixed(2) + ")."]);
  }
  let configuration;
  let weightCorrectionFactor;
  if (n === 1) {
    configuration = "single";
    weightCorrectionFactor = 1;
  } else if (n === 2) {
    configuration = "dual";
    weightCorrectionFactor = 1 / Math.sqrt(1 - wedge * wedge);
  } else if (n === 3 && sizeRatio >= CRADLED_MIN_RATIO) {
    configuration = "cradled";
    weightCorrectionFactor = 1 + (4 / 3) * wedge * wedge;
  } else if (n === 3) {
    configuration = "triangular";
    weightCorrectionFactor = 1 / Math.sqrt(1 - wedge * wedge);
  } else {
    configuration = "complex";
    weightCorrectionFactor = 1.4;
  }

  const totalWeight = cond.weight * n;                 // lbs/ft, all conductors
  const incomingTension = incomingAuto ? REEL_FEED_TENSION_FEET * totalWeight : incomingEntered;
  const effectiveFriction = weightCorrectionFactor * mu;

  // Straight run before the bends
  let T = incomingTension + effectiveFriction * totalWeight * lengthBefore;
  const tensionIntoFirstBend = T;
  if (numBends > 0 && !(T > 0)) {
    return invalidPull(raw, [
      "Tension entering the first bend is zero, so the bends cannot be evaluated. " +
      "Enter the incoming (reel or back) tension, or leave it blank to use 25 x cable weight.",
    ]);
  }

  // Bends
  const angleRad = numBends > 0 ? (bendAngle * Math.PI) / 180 : 0;
  for (let i = 0; i < numBends; i++) {
    T = T * Math.exp(effectiveFriction * angleRad);
  }
  const tensionOutLastBend = T;

  // Sidewall pressure at the last bend (highest tension). Not applicable without bends.
  let swbp = null;
  let swbpFormula = "not applicable (no bends)";
  if (numBends > 0) {
    const radiusFt = bendRadius / 12;
    if (configuration === "single") {
      swbp = tensionOutLastBend / radiusFt;
      swbpFormula = "T / R";
    } else if (configuration === "cradled") {
      swbp = ((3 * weightCorrectionFactor - 2) * tensionOutLastBend) / (3 * radiusFt);
      swbpFormula = "(3w - 2) T / (3R), cradled";
    } else if (configuration === "triangular") {
      swbp = (weightCorrectionFactor * tensionOutLastBend) / (2 * radiusFt);
      swbpFormula = "w T / (2R), triangular";
    } else {
      // No manufacturer formula verified for 2 or for 4 or more conductors: use the total tension (upper bound).
      swbp = tensionOutLastBend / radiusFt;
      swbpFormula = "T / R with total tension (upper bound)";
    }
  }

  // Straight run after the bends
  T += effectiveFriction * totalWeight * lengthAfter;

  const multiConductorFactor = n > 3 ? MULTI_CONDUCTOR_TENSION_FACTOR : 1;
  const maxTension = Math.round(cond.maxTensionPerConductor * n * multiConductorFactor);

  const conduitArea = Math.PI * Math.pow(pipe.id / 2, 2);
  const conductorArea = n * Math.PI * Math.pow(cond.od / 2, 2);
  const fillPercent = (conductorArea / conduitArea) * 100;
  // NEC Chapter 9, Table 1: 53% for 1 conductor, 31% for 2, 40% for more than 2
  const necFillLimit = n >= 3 ? 40 : n === 2 ? 31 : 53;

  const jamApplicable = n === 3;
  const jamRisk = jamApplicable && sizeRatio >= JAM_ZONE_MIN && sizeRatio <= JAM_ZONE_MAX ? "high" : "none";

  const tensionOk = T <= maxTension;
  const swbpApplicable = numBends > 0;
  const swbpOk = swbpApplicable ? swbp <= SWBP_LIMIT_LBS_PER_FT : null;   // null = not applicable
  const fillOk = fillPercent <= necFillLimit;
  const allPass = tensionOk && swbpOk !== false && fillOk && jamRisk !== "high";

  return {
    valid: true,
    errors: [],
    summary: allPass ? { state: "pass", label: "ALL CHECKS PASS" } : { state: "fail", label: "CHECK FAILURES" },
    conductorSize: raw.conductorSize,
    conduitSize: raw.conduitSize,
    numConductors: n,
    numBends,
    configuration,
    weightCorrectionFactor,
    incomingTension,
    incomingTensionAuto: incomingAuto,
    tensionIntoFirstBend,
    tensionOutLastBend,
    totalTension: T,
    maxTension,
    multiConductorFactor,
    tensionOk,
    swbp,
    swbpApplicable,
    swbpFormula,
    swbpLimit: SWBP_LIMIT_LBS_PER_FT,
    swbpOk,
    jamRatio: sizeRatio,
    jamApplicable,
    jamRisk,
    fillPercent,
    necFillLimit,
    fillOk,
    totalWeight,
    conductorOd: cond.od,
    conduitId: pipe.id,
  };
}
// ==== END CALC CORE ====

// Same inputs as before, plus incomingTension (blank = 25 x cable weight).
// Numeric values may be numbers or the raw text of an input; blank or malformed values are
// reported in result.errors and are never treated as zero.
function calculateTension({
  conductorSize,
  conduitSize,
  numConductors,
  straightLengthBefore,
  straightLengthAfter,
  numBends,
  bendRadius,
  bendAngle,
  frictionCoeff,
  incomingTension,
}) {
  return computeCablePull({
    conductorSize,
    conduitSize,
    numConductors,
    frictionCoeff,
    incomingTension,
    straightBefore: straightLengthBefore,
    straightAfter: straightLengthAfter,
    numBends,
    bendRadius,
    bendAngle,
  });
}

function StatusBadge({ ok, label, na = false }) {
  if (na) {
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 12px",
          borderRadius: 20,
          fontSize: 12,
          fontWeight: 600,
          letterSpacing: "0.02em",
          background: "#171717",
          color: "#a3a3a3",
          border: "1px solid #404040",
        }}
      >
        N/A
      </span>
    );
  }
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 12px",
        borderRadius: 20,
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: "0.02em",
        background: ok ? "#0a2e1a" : "#2e0a0a",
        color: ok ? "#4ade80" : "#f87171",
        border: `1px solid ${ok ? "#166534" : "#7f1d1d"}`,
      }}
    >
      <span style={{ fontSize: 10 }}>{ok ? "✓" : "✗"}</span>
      {label}
    </span>
  );
}

function ResultRow({ label, value, unit, status, note }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "14px 0",
        borderBottom: "1px solid #1a1a1a",
      }}
    >
      <div>
        <div style={{ color: "#a3a3a3", fontSize: 13, marginBottom: 2 }}>{label}</div>
        {note && <div style={{ color: "#525252", fontSize: 11 }}>{note}</div>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 20, fontWeight: 700, color: "#e5e5e5", fontFamily: "'JetBrains Mono', monospace" }}>
          {value}
        </span>
        <span style={{ color: "#525252", fontSize: 12 }}>{unit}</span>
        {status === null && <StatusBadge na />}
        {status !== undefined && status !== null && <StatusBadge ok={status} label={status ? "PASS" : "FAIL"} />}
      </div>
    </div>
  );
}

function InputField({ label, value, onChange, unit, type = "number", min, max, step, placeholder, hint, children }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: "block", fontSize: 12, color: "#737373", marginBottom: 6, letterSpacing: "0.04em", textTransform: "uppercase" }}>
        {label}
      </label>
      {children || (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input
            type={type}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            min={min}
            max={max}
            step={step}
            placeholder={placeholder}
            style={{
              flex: 1,
              background: "#0a0a0a",
              border: "1px solid #262626",
              borderRadius: 8,
              padding: "10px 14px",
              color: "#e5e5e5",
              fontSize: 15,
              fontFamily: "'JetBrains Mono', monospace",
              outline: "none",
            }}
          />
          {unit && <span style={{ color: "#525252", fontSize: 12, minWidth: 30 }}>{unit}</span>}
        </div>
      )}
      {hint && <div style={{ fontSize: 11, color: "#525252", marginTop: 6, lineHeight: 1.5 }}>{hint}</div>}
    </div>
  );
}

function SelectField({ label, value, onChange, options }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <label style={{ display: "block", fontSize: 12, color: "#737373", marginBottom: 6, letterSpacing: "0.04em", textTransform: "uppercase" }}>
        {label}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: "100%",
          background: "#0a0a0a",
          border: "1px solid #262626",
          borderRadius: 8,
          padding: "10px 14px",
          color: "#e5e5e5",
          fontSize: 15,
          outline: "none",
          cursor: "pointer",
        }}
      >
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function CablePullCalculator() {
  const [conductorSize, setConductorSize] = useState("600 MCM");
  const [conduitSize, setConduitSize] = useState('4"');
  const [numConductors, setNumConductors] = useState(3);
  const [straightBefore, setStraightBefore] = useState(80);
  const [straightAfter, setStraightAfter] = useState(0);
  const [numBends, setNumBends] = useState(3);
  const [bendRadius, setBendRadius] = useState(16);
  const [bendAngle, setBendAngle] = useState(90);
  const [frictionCoeff, setFrictionCoeff] = useState(0.35);
  const [incomingTension, setIncomingTension] = useState("");

  const results = useMemo(
    () =>
      calculateTension({
        conductorSize,
        conduitSize,
        numConductors,
        straightLengthBefore: straightBefore,
        straightLengthAfter: straightAfter,
        numBends,
        bendRadius,
        bendAngle,
        frictionCoeff,
        incomingTension,
      }),
    [conductorSize, conduitSize, numConductors, straightBefore, straightAfter, numBends, bendRadius, bendAngle, frictionCoeff, incomingTension]
  );

  const valid = results.valid;
  const allPass = results.summary.state === "pass";
  const utilization = valid ? (results.totalTension / results.maxTension) * 100 : 0;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#050505",
        color: "#e5e5e5",
        fontFamily: "'Inter', -apple-system, sans-serif",
        padding: "0",
      }}
    >
      <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{ padding: "32px 24px 24px", borderBottom: "1px solid #1a1a1a" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              background: "linear-gradient(135deg, #f59e0b, #d97706)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
              fontWeight: 800,
              color: "#000",
            }}
          >
            ⚡
          </div>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0, letterSpacing: "-0.02em" }}>Cable pull tension calculator</h1>
            <p style={{ fontSize: 12, color: "#525252", margin: 0 }}>NEC Ch. 9 · Capstan equation · SWBP analysis</p>
          </div>
        </div>
      </div>

      <div style={{ padding: "24px", maxWidth: 640, margin: "0 auto" }}>
        {/* Conductor & Conduit */}
        <div style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 11, color: "#525252", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 16, fontWeight: 600 }}>
            Conductor & conduit
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <SelectField label="Conductor size" value={conductorSize} onChange={setConductorSize} options={Object.keys(CONDUCTORS)} />
            <SelectField label="Conduit size" value={conduitSize} onChange={setConduitSize} options={Object.keys(CONDUIT_SIZES)} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <InputField label="Number of conductors" value={numConductors} onChange={setNumConductors} min={1} max={6} step={1} />
            <InputField label="Friction coefficient" value={frictionCoeff} onChange={setFrictionCoeff} min={0.1} max={0.8} step={0.05} />
          </div>
        </div>

        {/* Route Geometry */}
        <div style={{ marginBottom: 32 }}>
          <h2 style={{ fontSize: 11, color: "#525252", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 16, fontWeight: 600 }}>
            Route geometry
          </h2>
          <InputField
            label="Incoming tension at conduit entry"
            value={incomingTension}
            onChange={setIncomingTension}
            unit="lbs"
            min={0}
            placeholder="blank = 25 × cable weight"
            hint="Reel or back tension. Leave blank to use 25 × total cable weight per foot (Southwire approximation for a reel fed horizontally)."
          />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <InputField label="Straight run before bend" value={straightBefore} onChange={setStraightBefore} unit="ft" min={0} />
            <InputField label="Straight run after bend" value={straightAfter} onChange={setStraightAfter} unit="ft" min={0} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            <InputField label="Number of bends" value={numBends} onChange={setNumBends} min={0} max={10} step={1} />
            <InputField label="Bend radius" value={bendRadius} onChange={setBendRadius} unit="in" min={1} />
            <InputField label="Bend angle" value={bendAngle} onChange={setBendAngle} unit="°" min={0} max={360} />
          </div>
        </div>

        {/* Conduit cross-section mini diagram */}
        {valid && (
          <div style={{ marginBottom: 32, background: "#0a0a0a", borderRadius: 12, border: "1px solid #1a1a1a", padding: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
              <svg width="100" height="100" viewBox="0 0 100 100">
                {/* Conduit */}
                <circle cx="50" cy="50" r="42" fill="none" stroke="#333" strokeWidth="3" />
                <circle cx="50" cy="50" r="38" fill="none" stroke="#262626" strokeWidth="1" strokeDasharray="3 2" />
                {/* Conductors in trefoil */}
                {results.numConductors >= 1 && <circle cx="50" cy="35" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.8" />}
                {results.numConductors >= 2 && <circle cx="37" cy="58" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.6" />}
                {results.numConductors >= 3 && <circle cx="63" cy="58" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.7" />}
                {results.numConductors >= 4 && <circle cx="50" cy="65" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.5" />}
              </svg>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, color: "#737373", marginBottom: 8 }}>Cross-section</div>
                <div style={{ fontSize: 13, color: "#a3a3a3", lineHeight: 1.7 }}>
                  {results.numConductors}× {conductorSize} ({results.conductorOd}" OD)
                  <br />
                  in {conduitSize} conduit ({results.conduitId}" ID)
                  <br />
                  <span style={{ color: results.fillOk ? "#4ade80" : "#f87171" }}>
                    {results.fillPercent.toFixed(1)}% fill
                  </span>
                  <span style={{ color: "#525252" }}> (NEC max {results.necFillLimit}%)</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Results: incomplete inputs are listed and nothing is shown as a pass */}
        {!valid && (
          <div style={{ marginBottom: 32 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 16,
              }}
            >
              <h2 style={{ fontSize: 11, color: "#525252", letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 600, margin: 0 }}>
                Results
              </h2>
              <StatusBadge ok={false} label={results.summary.label} />
            </div>
            <div style={{ background: "#0a0a0a", borderRadius: 12, border: "1px solid #7f1d1d", padding: "4px 20px" }}>
              {results.errors.map((message) => (
                <div key={message} style={{ color: "#f87171", fontSize: 13, lineHeight: 1.6, padding: "12px 0", borderBottom: "1px solid #1a1a1a" }}>
                  {message}
                </div>
              ))}
              <div style={{ color: "#737373", fontSize: 13, lineHeight: 1.6, padding: "12px 0" }}>
                No check has been evaluated. Nothing on this page is a pass until every input is complete.
              </div>
            </div>
          </div>
        )}

        {/* Results */}
        {valid && (
          <div style={{ marginBottom: 32 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 16,
              }}
            >
              <h2 style={{ fontSize: 11, color: "#525252", letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 600, margin: 0 }}>
                Results
              </h2>
              <StatusBadge ok={allPass} label={results.summary.label} />
            </div>

            <div
              style={{
                background: "#0a0a0a",
                borderRadius: 12,
                border: `1px solid ${allPass ? "#14532d" : "#7f1d1d"}`,
                padding: "4px 20px",
              }}
            >
              <ResultRow
                label="Maximum pulling tension"
                value={results.totalTension.toFixed(0)}
                unit="lbs"
                status={results.tensionOk}
                note={`Limit: ${results.maxTension.toLocaleString()} lbs (${results.numConductors}× ${conductorSize}${
                  results.multiConductorFactor < 1 ? ` × ${results.multiConductorFactor} for more than 3 conductors` : ""
                }) · conductor limit only, pulling device not checked`}
              />
              {results.swbpApplicable ? (
                <ResultRow
                  label="Sidewall bearing pressure"
                  value={results.swbp.toFixed(0)}
                  unit="lbs/ft"
                  status={results.swbpOk}
                  note={`Limit: ${results.swbpLimit} lbs/ft (Southwire building wire, 8 AWG and larger) · ${results.swbpFormula}`}
                />
              ) : (
                <ResultRow
                  label="Sidewall bearing pressure"
                  value="—"
                  unit=""
                  status={null}
                  note="Not applicable: the route has no bends"
                />
              )}
              <ResultRow
                label="Conduit fill"
                value={results.fillPercent.toFixed(1)}
                unit="%"
                status={results.fillOk}
                note={`NEC limit: ${results.necFillLimit}% for ${results.numConductors} conductor${results.numConductors > 1 ? "s" : ""}`}
              />
              <ResultRow
                label="Jam ratio (D/d)"
                value={results.jamRatio.toFixed(2)}
                unit=""
                status={results.jamApplicable ? results.jamRisk !== "high" : null}
                note={results.jamApplicable ? "Jam zone: 2.5–3.2 for 3 conductors" : "Not evaluated: jam check is for 3 conductors only"}
              />
              <ResultRow
                label="Incoming tension"
                value={results.incomingTension.toFixed(0)}
                unit="lbs"
                note={results.incomingTensionAuto ? "25 × cable weight (reel fed horizontally)" : "entered value"}
              />
              <ResultRow
                label="Weight correction factor (w)"
                value={results.weightCorrectionFactor.toFixed(3)}
                unit=""
                note={`${results.configuration} configuration`}
              />
              <div style={{ borderBottom: "none", padding: "14px 0" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#a3a3a3", fontSize: 13 }}>Cable weight (total)</span>
                  <span style={{ color: "#737373", fontSize: 14, fontFamily: "'JetBrains Mono', monospace" }}>
                    {results.totalWeight.toFixed(2)} lbs/ft
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tension bar visualization */}
        {valid && (
          <div style={{ marginBottom: 32, background: "#0a0a0a", borderRadius: 12, border: "1px solid #1a1a1a", padding: 20 }}>
            <div style={{ fontSize: 12, color: "#737373", marginBottom: 12 }}>Tension utilization</div>
            <div style={{ position: "relative", height: 32, background: "#171717", borderRadius: 8, overflow: "hidden" }}>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  height: "100%",
                  width: `${Math.min(100, utilization)}%`,
                  background: results.tensionOk
                    ? `linear-gradient(90deg, #166534, ${utilization > 75 ? "#854d0e" : "#15803d"})`
                    : "linear-gradient(90deg, #991b1b, #dc2626)",
                  borderRadius: 8,
                  transition: "width 0.5s ease",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  top: "50%",
                  left: 12,
                  transform: "translateY(-50%)",
                  fontSize: 12,
                  fontWeight: 700,
                  fontFamily: "'JetBrains Mono', monospace",
                  color: "#fff",
                  zIndex: 1,
                }}
              >
                {utilization.toFixed(0)}%
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 11, color: "#525252" }}>
              <span>0 lbs</span>
              <span>{results.maxTension.toLocaleString()} lbs (max)</span>
            </div>
          </div>
        )}

        {/* Reference & Methodology */}
        <div
          style={{
            background: "#0a0a0a",
            borderRadius: 12,
            border: "1px solid #1a1a1a",
            padding: 20,
            marginBottom: 16,
          }}
        >
          <h3 style={{ fontSize: 11, color: "#525252", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 12, fontWeight: 600 }}>
            Methodology & references
          </h3>
          <div style={{ fontSize: 12, color: "#525252", lineHeight: 1.8 }}>
            <p style={{ margin: "0 0 8px" }}>
              Straight runs: T_out = w·μ·W·L + T_in. Bends (capstan approximation): T_out = T_in · e^(w·μ·φ) per bend. W is the total cable weight per foot and w is the weight correction factor: 1 for one conductor; for three conductors 1 + (4/3)·(d/(D−d))² when cradled (D/d ≥ 2.5) or 1/√(1 − (d/(D−d))²) when triangular; 1.4 for four or more; two conductors use the triangular factor (Southwire Power Cable Installation Guide, equations E-7 and E-15 to E-19). Incoming tension defaults to 25·W, the Southwire approximation for a reel fed horizontally (Installation and Application Guide for 600V Conductors).
            </p>
            <p style={{ margin: "0 0 8px" }}>
              Sidewall bearing pressure at the last bend: T/R for one conductor, (3w−2)·T/(3R) for three cradled, w·T/(2R) for three triangular, with T the tension leaving the bend and R the bend radius in feet (equations E-20 to E-22). For two conductors and for four or more, T/R with the total tension is used as an upper bound. The result depends on which radius is entered: the inside radius of a bend is smaller than its centerline radius and gives a higher pressure, so confirm the basis with the cable manufacturer. Jam ratio D/d is checked for 3-conductor pulls only; the 2.5–3.2 zone covers the bands that Southwire's jamming-probability figure (F-16) marks moderate or significant (2.5–3.0) and small (3.0–3.2).
            </p>
            <p style={{ margin: 0 }}>
              Conductor weights and ODs from Southwire SIMpull XHHW-2 Copper (SPEC 10006) and RHW-2 (SPEC 10010). Max pulling tension per Southwire Maximum Pulling Tension table (Edition 2, Volume 2): 0.008 lb/cmil × number of conductors, × 0.8 for more than three conductors. This is the conductor limit only; the rating of the pulling eye, grip, rope and swivel is not checked. SWBP limit of 1,000 lbs/ft is the Southwire recommended maximum sidewall pressure for its building wire single conductors 8 AWG and larger (Edition 9, Volume 2); other cables and other manufacturers have different limits. NEC Chapter 9, Table 1 fill limits applied.
            </p>
          </div>
        </div>

        {/* Disclaimer */}
        <div
          style={{
            background: "#1a0a0a",
            borderRadius: 12,
            border: "1px solid #2a1515",
            padding: 20,
            marginBottom: 32,
          }}
        >
          <h3 style={{ fontSize: 11, color: "#f87171", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 10, fontWeight: 600 }}>
            ⚠ Disclaimer — preliminary estimates only
          </h3>
          <div style={{ fontSize: 12, color: "#737373", lineHeight: 1.8 }}>
            <p style={{ margin: "0 0 8px" }}>
              This calculator provides preliminary estimates for educational and planning purposes only. Results are not a substitute for a professional engineering analysis and shall not be used for construction, permitting, or installation decisions.
            </p>
            <p style={{ margin: "0 0 8px" }}>
              This tool does not constitute a professional engineering service, is not reviewed or sealed by a licensed Professional Engineer, and carries no warranty of accuracy or fitness for any particular purpose. Actual cable pull conditions vary based on conduit condition, lubrication, ambient temperature, pull direction (horizontal vs. vertical vs. inclined), number and sequence of bends, and manufacturer-specific cable properties.
            </p>
            <p style={{ margin: 0 }}>
              A licensed Professional Engineer should be consulted for project-specific cable pulling tension calculations, particularly for complex routes, critical infrastructure, or installations requiring code compliance documentation.
            </p>
          </div>
        </div>

        {/* Footer / CTA */}
        <div
          style={{
            textAlign: "center",
            padding: "24px 0 40px",
            borderTop: "1px solid #1a1a1a",
          }}
        >
          <p style={{ color: "#404040", fontSize: 12, margin: "0 0 8px" }}>
            Need a stamped cable pull tension analysis for your project?
          </p>
          <p style={{ color: "#737373", fontSize: 13, margin: 0 }}>
            Oasis Engineering LLC · oasisengineering.com
          </p>
        </div>
      </div>
    </div>
  );
}

export { calculateTension, computeCablePull, CONDUCTORS, CONDUIT_SIZES };
