import { useState, useMemo } from "react";

// Conductor data from Southwire SIMpull XHHW-2 Copper (SPEC 10006) and RHW-2 (SPEC 10010)
// weight: total insulated conductor weight in lbs/ft (from Southwire published data)
// od: approx outside diameter in inches (from Southwire Table 1)
// maxTensionPerConductor: from Southwire Maximum Pulling Tension table (Edition 2, Vol 2)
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

function jamRatio(conduitId, conductorOd, numConductors) {
  if (numConductors === 1) return { ratio: conduitId / conductorOd, risk: "none" };
  if (numConductors === 3) {
    const ratio = conduitId / conductorOd;
    const inJamZone = ratio >= 2.5 && ratio <= 3.2;
    return { ratio, risk: inJamZone ? "high" : "none" };
  }
  return { ratio: conduitId / conductorOd, risk: "none" };
}

function fillPercent(conduitId, conductorOd, numConductors) {
  const conduitArea = Math.PI * (conduitId / 2) ** 2;
  const conductorArea = numConductors * Math.PI * (conductorOd / 2) ** 2;
  return (conductorArea / conduitArea) * 100;
}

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
}) {
  const cond = CONDUCTORS[conductorSize];
  const pipe = CONDUIT_SIZES[conduitSize];
  if (!cond || !pipe) return null;

  // Total conductor weight (all conductors in the pull)
  const totalWeight = cond.weight * numConductors;
  const angleRad = (bendAngle * Math.PI) / 180;

  // Max tension scales with number of conductors (per Southwire pulling tension table)
  const maxPullTension = cond.maxTensionPerConductor * numConductors;

  // Straight pull tension: T = W × L × μ
  let T = totalWeight * straightLengthBefore * frictionCoeff;

  // Each bend multiplies tension via capstan equation: T_out = T_in × e^(μθ)
  for (let i = 0; i < numBends; i++) {
    T = T * Math.exp(frictionCoeff * angleRad);
  }

  // SWBP at the LAST bend (worst case — highest accumulated tension)
  // SP = T / R where R is in feet (per Southwire methodology)
  const swbp = bendRadius > 0 ? T / (bendRadius / 12) : 0;

  // Tension through straight run after bends
  T += totalWeight * straightLengthAfter * frictionCoeff;

  // SWBP limit: 1000 lbs/ft for building wire 8 AWG and larger per Southwire (Edition 9, Vol 2)
  // 500 lbs/ft for 14/12/10 AWG
  const swbpLimit = 1000;

  // Jam ratio
  const jam = jamRatio(pipe.id, cond.od, numConductors);

  // Fill percentage
  const fill = fillPercent(pipe.id, cond.od, numConductors);

  // NEC fill check (40% for 3+ conductors, 31% for 2, 53% for 1)
  const necFillLimit = numConductors >= 3 ? 40 : numConductors === 2 ? 31 : 53;

  return {
    totalTension: T,
    maxTension: maxPullTension,
    tensionOk: T <= maxPullTension,
    swbp,
    swbpLimit,
    swbpOk: swbp <= swbpLimit,
    jamRatio: jam.ratio,
    jamRisk: jam.risk,
    fillPercent: fill,
    necFillLimit,
    fillOk: fill <= necFillLimit,
    totalWeight,
    conductorOd: cond.od,
    conduitId: pipe.id,
  };
}

function StatusBadge({ ok, label }) {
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
        {status !== undefined && <StatusBadge ok={status} label={status ? "PASS" : "FAIL"} />}
      </div>
    </div>
  );
}

function InputField({ label, value, onChange, unit, type = "number", min, max, step, children }) {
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
            onChange={(e) => onChange(type === "number" ? parseFloat(e.target.value) || 0 : e.target.value)}
            min={min}
            max={max}
            step={step}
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
      }),
    [conductorSize, conduitSize, numConductors, straightBefore, straightAfter, numBends, bendRadius, bendAngle, frictionCoeff]
  );

  const allPass = results && results.tensionOk && results.swbpOk && results.fillOk && results.jamRisk !== "high";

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
        {results && (
          <div style={{ marginBottom: 32, background: "#0a0a0a", borderRadius: 12, border: "1px solid #1a1a1a", padding: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
              <svg width="100" height="100" viewBox="0 0 100 100">
                {/* Conduit */}
                <circle cx="50" cy="50" r="42" fill="none" stroke="#333" strokeWidth="3" />
                <circle cx="50" cy="50" r="38" fill="none" stroke="#262626" strokeWidth="1" strokeDasharray="3 2" />
                {/* Conductors in trefoil */}
                {numConductors >= 1 && <circle cx="50" cy="35" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.8" />}
                {numConductors >= 2 && <circle cx="37" cy="58" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.6" />}
                {numConductors >= 3 && <circle cx="63" cy="58" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.7" />}
                {numConductors >= 4 && <circle cx="50" cy="65" r={Math.min(14, (results.conductorOd / results.conduitId) * 38)} fill="#d97706" opacity="0.5" />}
              </svg>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12, color: "#737373", marginBottom: 8 }}>Cross-section</div>
                <div style={{ fontSize: 13, color: "#a3a3a3", lineHeight: 1.7 }}>
                  {numConductors}× {conductorSize} ({results.conductorOd}" OD)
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

        {/* Results */}
        {results && (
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
              <StatusBadge ok={allPass} label={allPass ? "ALL CHECKS PASS" : "CHECK FAILURES"} />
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
                note={`Limit: ${results.maxTension.toLocaleString()} lbs (${numConductors}× ${conductorSize})`}
              />
              <ResultRow
                label="Sidewall bearing pressure"
                value={results.swbp.toFixed(0)}
                unit="lbs/ft"
                status={results.swbpOk}
                note={`Limit: ${results.swbpLimit} lbs/ft (Southwire, bldg wire ≥8 AWG)`}
              />
              <ResultRow
                label="Conduit fill"
                value={results.fillPercent.toFixed(1)}
                unit="%"
                status={results.fillOk}
                note={`NEC limit: ${results.necFillLimit}% for ${numConductors} conductor${numConductors > 1 ? "s" : ""}`}
              />
              <ResultRow
                label="Jam ratio (D/d)"
                value={results.jamRatio.toFixed(2)}
                unit=""
                status={results.jamRisk !== "high"}
                note={numConductors === 3 ? "Jam zone: 2.5–3.2 for 3 conductors" : "Jam check for 3 conductors only"}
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
        {results && (
          <div style={{ marginBottom: 32, background: "#0a0a0a", borderRadius: 12, border: "1px solid #1a1a1a", padding: 20 }}>
            <div style={{ fontSize: 12, color: "#737373", marginBottom: 12 }}>Tension utilization</div>
            <div style={{ position: "relative", height: 32, background: "#171717", borderRadius: 8, overflow: "hidden" }}>
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  height: "100%",
                  width: `${Math.min(100, (results.totalTension / results.maxTension) * 100)}%`,
                  background: results.tensionOk
                    ? `linear-gradient(90deg, #166534, ${results.totalTension / results.maxTension > 0.75 ? "#854d0e" : "#15803d"})`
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
                {((results.totalTension / results.maxTension) * 100).toFixed(0)}%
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
              Tension calculated using the capstan (belt friction) equation: T_final = T · (e^(μθ))^n. Sidewall bearing pressure SP = T/R at the bend. Jam ratio per IEEE/NFPA guidelines for 3-conductor pulls.
            </p>
            <p style={{ margin: 0 }}>
              Conductor weights and ODs from Southwire SIMpull XHHW-2 Copper (SPEC 10006) and RHW-2 (SPEC 10010). Max pulling tensions from Southwire Maximum Pulling Tension table (Edition 2, Volume 2). SWBP limit of 1,000 lbs/ft per Southwire recommended maximum sidewall pressure for building wire 8 AWG and larger (Edition 9, Volume 2). NEC Chapter 9, Table 1 fill limits applied.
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
