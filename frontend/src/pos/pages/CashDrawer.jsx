import { useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";
import { usePosAuth } from "../PosAuthContext.jsx";

const OUT_REASONS = ["Bank deposit", "Tip", "Purchase or payment", "Other"];

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff", boxSizing: "border-box" };

function money(n) {
  return "₦" + Math.round(n || 0).toLocaleString("en-NG");
}
function fmtDateTime(d) {
  return new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function CashDrawer() {
  const { currentStaff } = usePosAuth();
  const [movements, setMovements] = useState(null);
  const [sales, setSales] = useState(null);
  const [staffList, setStaffList] = useState([]);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null); // "out" | "in" | "opening"
  const [formAmount, setFormAmount] = useState("");
  const [formReason, setFormReason] = useState(OUT_REASONS[0]);
  const [formNote, setFormNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);

  function load() {
    return Promise.all([posApi.cashMovements(), posApi.listSales(), posApi.listStaff()])
      .then(([m, s, st]) => { setMovements(m); setSales(s); setStaffList(st); })
      .catch((e) => setError(e.message));
  }
  useEffect(() => { load(); }, []);

  const staffName = (id) => staffList.find((s) => s.id === id)?.name || "";

  const summary = useMemo(() => {
    if (!movements || !sales) return null;
    // Latest opening count re-anchors the running balance.
    const opening = movements.find((m) => m.kind === "opening") || null;
    const anchor = opening ? new Date(opening.created_at) : new Date(0);
    const openingAmount = opening ? opening.amount : 0;

    const cashSales = sales
      .filter((s) => !s.voided && s.payment_method === "Cash" && new Date(s.timestamp) > anchor)
      .reduce((sum, s) => sum + s.total, 0);

    let manualIn = 0;
    let manualOut = 0;
    movements.forEach((m) => {
      if (new Date(m.created_at) <= anchor) return; // at/before the anchor count
      if (m.kind === "in") manualIn += m.amount;
      else if (m.kind === "out") manualOut += m.amount;
    });

    return {
      opening,
      openingAmount,
      cashSales,
      manualIn,
      manualOut,
      balance: openingAmount + cashSales + manualIn - manualOut,
    };
  }, [movements, sales]);

  function openForm(m) {
    setMode(m);
    setFormAmount("");
    setFormReason(OUT_REASONS[0]);
    setFormNote("");
    setError("");
  }

  async function save() {
    const amount = Number(formAmount || 0);
    if (!amount || amount < 0) { setError("Enter an amount."); return; }
    setBusy(true);
    setError("");
    const payload = {
      kind: mode,
      category: mode === "out" ? formReason : mode === "opening" ? "Opening count" : "Cash added",
      amount,
      note: formNote.trim() || null,
      staff_id: currentStaff?.id ?? null,
    };
    try {
      await posApi.addCashMovement(payload);
      setMode(null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    try {
      await posApi.deleteCashMovement(id);
      setConfirmingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  if (movements === null || sales === null) return <p>Loading&hellip;</p>;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      <div className="panel">
        <div className="label" style={{ color: "var(--ink-soft)", fontSize: 13 }}>Cash in drawer</div>
        <div style={{ fontSize: 34, fontWeight: 800, lineHeight: 1.1, margin: "2px 0 8px" }}>{money(summary.balance)}</div>
        <div style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>
          {summary.opening
            ? <>Counted {money(summary.openingAmount)} on {fmtDateTime(summary.opening.created_at)}</>
            : <>No opening count set yet — set one to anchor the balance.</>}
          {" · "}+{money(summary.cashSales)} cash sales
          {summary.manualIn > 0 && <> · +{money(summary.manualIn)} added</>}
          {summary.manualOut > 0 && <> · −{money(summary.manualOut)} removed</>}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <button className="log-btn" onClick={() => openForm("out")}>− Remove cash</button>
          <button className="link-btn" onClick={() => openForm("in")}>+ Add cash</button>
          <button className="link-btn" onClick={() => openForm("opening")}>Count / reset balance</button>
        </div>

        {mode && (
          <div style={{ background: "var(--cream-2)", borderRadius: 8, padding: 12, marginTop: 12 }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>
              {mode === "out" ? "Remove cash" : mode === "in" ? "Add cash" : "Set counted balance"}
            </div>
            <div className="form-grid">
              {mode === "out" && (
                <div className="form-field"><label style={label}>Reason</label>
                  <select value={formReason} onChange={(e) => setFormReason(e.target.value)} style={field}>
                    {OUT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              )}
              <div className="form-field"><label style={label}>Amount (₦)</label>
                <input type="number" min="0" value={formAmount} onChange={(e) => setFormAmount(e.target.value)} style={field} placeholder="0" autoFocus />
              </div>
              <div className="form-field"><label style={label}>Note (optional)</label>
                <input value={formNote} onChange={(e) => setFormNote(e.target.value)} style={field}
                  placeholder={mode === "out" ? "e.g. deposited to Zenith" : mode === "opening" ? "e.g. morning count" : "e.g. float top-up"} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <button className="log-btn" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
              <button className="link-btn" onClick={() => setMode(null)}>Cancel</button>
            </div>
            {mode === "opening" && (
              <div style={{ fontSize: 11.5, color: "var(--ink-soft)", marginTop: 8 }}>
                Enter the cash actually in the drawer now. This becomes the new starting point; cash sales and adjustments after it build the running balance.
              </div>
            )}
          </div>
        )}
      </div>

      <div className="panel">
        <h3 style={{ marginTop: 0 }}>History</h3>
        {movements.length === 0 ? (
          <div className="empty-note">No cash movements yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="log-table">
              <thead>
                <tr><th>When</th><th>What</th><th style={{ textAlign: "right" }}>Amount</th><th>By</th><th></th></tr>
              </thead>
              <tbody>
                {movements.map((m) => {
                  const sign = m.kind === "out" ? "−" : m.kind === "in" ? "+" : "";
                  const color = m.kind === "out" ? "#9c2626" : m.kind === "in" ? "#1e7d34" : "var(--ink)";
                  const what = m.kind === "opening" ? "Opening count" : m.kind === "in" ? "Cash added" : m.category;
                  return (
                    <tr key={m.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDateTime(m.created_at)}</td>
                      <td>{what}{m.note ? <span style={{ color: "var(--ink-soft)" }}> — {m.note}</span> : ""}</td>
                      <td style={{ textAlign: "right", fontWeight: 700, color, whiteSpace: "nowrap" }}>{sign}{money(m.amount)}</td>
                      <td style={{ whiteSpace: "nowrap", color: "var(--ink-soft)" }}>{staffName(m.staff_id)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        {confirmingId === m.id ? (
                          <>
                            <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => remove(m.id)}>Delete</button>
                            <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => setConfirmingId(null)}>Cancel</button>
                          </>
                        ) : (
                          <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirmingId(m.id)}>✕</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
