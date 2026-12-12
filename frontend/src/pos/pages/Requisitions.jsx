import { useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";
import { usePosAuth } from "../PosAuthContext.jsx";

// Suggestions from the OPEX sheet's Aux lists — editable (datalist), not fixed.
const DEPTS = ["Hot Kitchen", "Bakery", "Drinks", "Front Office", "Pottery", "General", "CEO"];
const BANKS = ["Zenith Rev", "Providus Rev", "Providus Opex", "GTB", "Cash"];

const STATUS = {
  pending: { label: "Pending", bg: "#fdecd0", color: "#9a6612" },
  approved: { label: "Approved", bg: "#d9e8fb", color: "#1d5fa8" },
  debit_pending: { label: "Debit pending", bg: "#efe8da", color: "#7a6433" },
  paid: { label: "Paid", bg: "#dff0e0", color: "#1e7d34" },
  declined: { label: "Declined", bg: "#fde0e0", color: "#9c2626" },
};

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff", boxSizing: "border-box" };

function money(n) {
  return "₦" + Math.round(n || 0).toLocaleString("en-NG");
}
function fmtDate(d) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function monthLabel(key) {
  return new Date(key + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const BLANK = {
  date: "", requested_by: "", vendor_name: "", description: "",
  unit_price: "", units: "1", total_price: "", notes: "",
};

export default function Requisitions() {
  const { currentStaff } = usePosAuth();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [payingId, setPayingId] = useState(null);
  const [payForm, setPayForm] = useState({ paid_from: BANKS[0], paid_date: todayIso() });
  const [confirmingId, setConfirmingId] = useState(null);

  function load() {
    return posApi.requisitions().then(setRows).catch((e) => setError(e.message));
  }
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  // Auto-total from unit price × units (staff can still type over it).
  useEffect(() => {
    const up = Number(form.unit_price || 0);
    const u = Number(form.units || 0);
    if (up > 0 && u > 0) setForm((f) => ({ ...f, total_price: String(up * u) }));
  }, [form.unit_price, form.units]);

  function openNew() {
    setForm({ ...BLANK, date: todayIso() });
    setEditingId(null);
    setShowForm(true);
  }
  function openEdit(r) {
    setForm({
      date: r.date, requested_by: r.requested_by || "", vendor_name: r.vendor_name || "",
      description: r.description || "", unit_price: r.unit_price ? String(r.unit_price) : "",
      units: String(r.units || 1), total_price: r.total_price ? String(r.total_price) : "",
      notes: r.notes || "",
    });
    setEditingId(r.id);
    setShowForm(true);
  }

  async function save() {
    if (!form.date || !form.description.trim()) {
      setError("A date and a description are required.");
      return;
    }
    setBusy(true);
    setError("");
    const payload = {
      date: form.date,
      requested_by: form.requested_by.trim(),
      vendor_name: form.vendor_name.trim(),
      description: form.description.trim(),
      unit_price: Number(form.unit_price || 0),
      units: Number(form.units || 1),
      total_price: Number(form.total_price || 0),
      notes: form.notes.trim() || null,
    };
    try {
      if (editingId) await posApi.updateRequisition(editingId, payload);
      else await posApi.addRequisition({ ...payload, raised_by_staff_id: currentStaff?.id ?? null });
      setShowForm(false);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(r, status, extra = {}) {
    setError("");
    try {
      await posApi.setRequisitionStatus(r.id, { status, staff_id: currentStaff?.id ?? null, ...extra });
      setPayingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function remove(id) {
    try {
      await posApi.deleteRequisition(id);
      setConfirmingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const byMonth = useMemo(() => {
    const m = {};
    (rows || []).forEach((r) => {
      const k = (r.date || "").slice(0, 7);
      (m[k] = m[k] || []).push(r);
    });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [rows]);

  const pendingCount = (rows || []).filter((r) => r.status === "pending").length;

  if (rows === null) return <p>Loading&hellip;</p>;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0 }}>
            Requisitions{pendingCount > 0 && <span className="reason-tag" style={{ marginLeft: 8 }}>{pendingCount} pending</span>}
          </h3>
          <button className="link-btn" onClick={() => (showForm ? setShowForm(false) : openNew())}>
            {showForm ? "Cancel" : "+ New requisition"}
          </button>
        </div>

        {showForm && (
          <div style={{ background: "var(--cream-2)", borderRadius: 8, padding: 12, margin: "10px 0" }}>
            <div className="form-grid">
              <div className="form-field"><label style={label}>Date</label>
                <input type="date" value={form.date} onChange={set("date")} style={field} /></div>
              <div className="form-field"><label style={label}>Requested by</label>
                <input list="req-depts" value={form.requested_by} onChange={set("requested_by")} style={field} placeholder="Dept / person" />
                <datalist id="req-depts">{DEPTS.map((d) => <option key={d} value={d} />)}</datalist></div>
              <div className="form-field"><label style={label}>Vendor</label>
                <input value={form.vendor_name} onChange={set("vendor_name")} style={field} placeholder="Who we're buying from" /></div>
            </div>
            <div style={{ marginTop: 8 }}>
              <label style={label}>Description</label>
              <textarea value={form.description} onChange={set("description")} style={{ ...field, minHeight: 48, resize: "vertical" }} placeholder="What's being requested" />
            </div>
            <div className="form-grid" style={{ marginTop: 8 }}>
              <div className="form-field"><label style={label}>Unit price (₦)</label>
                <input type="number" min="0" value={form.unit_price} onChange={set("unit_price")} style={field} placeholder="0" /></div>
              <div className="form-field"><label style={label}>Units</label>
                <input type="number" min="1" value={form.units} onChange={set("units")} style={field} /></div>
              <div className="form-field"><label style={label}>Total (₦)</label>
                <input type="number" min="0" value={form.total_price} onChange={set("total_price")} style={field} placeholder="0" /></div>
            </div>
            <div style={{ marginTop: 8 }}>
              <label style={label}>Note (optional)</label>
              <input value={form.notes} onChange={set("notes")} style={field} placeholder="Anything to add" />
            </div>
            <button className="log-btn" style={{ marginTop: 10 }} disabled={busy} onClick={save}>
              {busy ? "Saving…" : editingId ? "Save changes" : "Raise requisition"}
            </button>
          </div>
        )}
      </div>

      {byMonth.length === 0 ? (
        <div className="panel"><div className="empty-note">No requisitions yet.</div></div>
      ) : (
        byMonth.map(([mk, items]) => {
          const total = items.reduce((s, r) => s + (r.total_price || 0), 0);
          const paid = items.filter((r) => r.status === "paid").reduce((s, r) => s + (r.total_price || 0), 0);
          return (
            <div className="panel" key={mk}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
                <h3 style={{ margin: 0 }}>{monthLabel(mk)}</h3>
                <span style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>
                  {money(paid)} paid · {money(total)} total
                </span>
              </div>
              {items.map((r) => {
                const st = STATUS[r.status] || STATUS.pending;
                return (
                  <div key={r.id} style={{ padding: "9px 0", borderBottom: "1px solid var(--line)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5 }}>
                          <strong>{r.description}</strong>
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 2 }}>
                          ERF #{r.id} · {fmtDate(r.date)}
                          {r.requested_by ? ` · ${r.requested_by}` : ""}
                          {r.vendor_name ? ` · ${r.vendor_name}` : ""}
                          {r.units > 1 ? ` · ${r.units} × ${money(r.unit_price)}` : ""}
                        </div>
                        {r.status === "paid" && (
                          <div style={{ fontSize: 12, color: "#1e7d34", marginTop: 2 }}>
                            Paid{r.paid_from ? ` from ${r.paid_from}` : ""}{r.paid_date ? ` · ${fmtDate(r.paid_date)}` : ""}
                          </div>
                        )}
                        {r.notes && <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 2 }}>“{r.notes}”</div>}
                      </div>
                      <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <div style={{ fontWeight: 700, fontSize: 15 }}>{money(r.total_price)}</div>
                        <span style={{ display: "inline-block", marginTop: 4, fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: st.bg, color: st.color }}>
                          {st.label}
                        </span>
                      </div>
                    </div>

                    {payingId === r.id ? (
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
                        <span style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>Paid from:</span>
                        <select value={payForm.paid_from} onChange={(e) => setPayForm((f) => ({ ...f, paid_from: e.target.value }))} style={{ ...field, width: "auto" }}>
                          {BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
                        </select>
                        <input type="date" value={payForm.paid_date} onChange={(e) => setPayForm((f) => ({ ...f, paid_date: e.target.value }))} style={{ ...field, width: "auto" }} />
                        <button className="link-btn" style={{ fontWeight: 700, color: "#1e7d34" }} onClick={() => setStatus(r, "paid", payForm)}>Confirm paid</button>
                        <button className="link-btn" onClick={() => setPayingId(null)}>Cancel</button>
                      </div>
                    ) : confirmingId === r.id ? (
                      <div style={{ fontSize: 12.5, marginTop: 8 }}>
                        Delete this requisition?{" "}
                        <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => remove(r.id)}>Yes</button>{"  "}
                        <button className="link-btn" onClick={() => setConfirmingId(null)}>No</button>
                      </div>
                    ) : (
                      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 8 }}>
                        {r.status === "pending" && (
                          <>
                            <button className="link-btn" style={{ fontWeight: 700, color: "#1d5fa8" }} onClick={() => setStatus(r, "approved")}>Approve</button>
                            <button className="link-btn" style={{ color: "var(--danger)" }} onClick={() => setStatus(r, "declined")}>Decline</button>
                          </>
                        )}
                        {(r.status === "approved" || r.status === "debit_pending") && (
                          <button className="link-btn" style={{ fontWeight: 700, color: "#1e7d34" }} onClick={() => { setPayForm({ paid_from: r.paid_from || BANKS[0], paid_date: todayIso() }); setPayingId(r.id); }}>Mark paid</button>
                        )}
                        {r.status === "approved" && (
                          <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setStatus(r, "debit_pending")}>Debit pending</button>
                        )}
                        {r.status === "declined" && (
                          <button className="link-btn" onClick={() => setStatus(r, "pending")}>Re-open</button>
                        )}
                        {r.status !== "paid" && (
                          <button className="link-btn" onClick={() => openEdit(r)}>Edit</button>
                        )}
                        <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirmingId(r.id)}>Delete</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })
      )}
    </>
  );
}
