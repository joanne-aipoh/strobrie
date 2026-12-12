import { Fragment, useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";
import { usePosAuth } from "../PosAuthContext.jsx";

// Suggestions from the OPEX sheet's Aux lists — editable (datalist), not fixed.
const DEPTS = ["Hot Kitchen", "Bakery", "Drinks", "Front Office", "General", "Joanne"];
const BANKS = ["Zenith Rev", "Providus Rev", "Providus Opex", "GTB", "Cash"];

// Matches the Excel's Payment Status column.
const STATUS = {
  not_paid: { label: "Not paid", bg: "#fde0e0", color: "#9c2626" },
  pending: { label: "Pending", bg: "#fdecd0", color: "#9a6612" },
  debit_pending: { label: "Debit pending", bg: "#efe8da", color: "#7a6433" },
  paid: { label: "Paid", bg: "#dff0e0", color: "#1e7d34" },
};
const STATUS_ORDER = ["not_paid", "pending", "debit_pending", "paid"];

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff", boxSizing: "border-box" };
const th = { padding: "4px 6px", fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.03em", borderBottom: "1px solid var(--line)" };
const td = { padding: "7px 6px", borderBottom: "1px solid var(--line)", verticalAlign: "top" };

function money(n) {
  return "₦" + Math.round(n || 0).toLocaleString("en-NG");
}
function fmtDate(d) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function fmtShort(d) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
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
  total_price: "", notes: "",
};

export default function Requisitions() {
  const { currentStaff } = usePosAuth();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [openId, setOpenId] = useState(null); // row whose detail/actions are expanded

  function load() {
    return posApi.requisitions().then(setRows).catch((e) => setError(e.message));
  }
  useEffect(() => { load(); }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function openNew() {
    setForm({ ...BLANK, date: todayIso() });
    setEditingId(null);
    setShowForm(true);
  }
  function openEdit(r) {
    setForm({
      date: r.date, requested_by: r.requested_by || "", vendor_name: r.vendor_name || "",
      description: r.description || "", total_price: r.total_price ? String(r.total_price) : "",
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

  async function setStatus(r, status) {
    if (status === r.status) return;
    setError("");
    try {
      await posApi.setRequisitionStatus(r.id, { status, staff_id: currentStaff?.id ?? null });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function setPaidFrom(r, paid_from) {
    setError("");
    try {
      // reuse the status endpoint (it accepts paid_from); keeps the row paid
      await posApi.setRequisitionStatus(r.id, { status: "paid", paid_from, staff_id: currentStaff?.id ?? null });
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

  const outstanding = (rows || []).filter((r) => r.status !== "paid").length;

  if (rows === null) return <p>Loading&hellip;</p>;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0 }}>
            Requisitions{outstanding > 0 && <span className="reason-tag" style={{ marginLeft: 8 }}>{outstanding} unpaid</span>}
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
              <div className="form-field"><label style={label}>Amount (₦)</label>
                <input type="number" min="0" value={form.total_price} onChange={set("total_price")} style={field} placeholder="0" /></div>
              <div className="form-field"><label style={label}>Note (optional)</label>
                <input value={form.notes} onChange={set("notes")} style={field} placeholder="Anything to add" /></div>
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
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ color: "var(--ink-soft)", textAlign: "left" }}>
                      <th style={th}>Date</th>
                      <th style={th}>Vendor</th>
                      <th style={th}>Description</th>
                      <th style={{ ...th, textAlign: "right" }}>Amount</th>
                      <th style={{ ...th, textAlign: "center" }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((r) => {
                      const st = STATUS[r.status] || STATUS.not_paid;
                      const open = openId === r.id;
                      return (
                        <Fragment key={r.id}>
                          <tr style={{ background: open ? "var(--cream-2)" : "transparent" }}>
                            <td style={{ ...td, whiteSpace: "nowrap", cursor: "pointer" }} onClick={() => { setOpenId(open ? null : r.id); setConfirmingId(null); }}>{fmtShort(r.date)}</td>
                            <td style={{ ...td, cursor: "pointer" }} onClick={() => { setOpenId(open ? null : r.id); setConfirmingId(null); }}>{r.vendor_name || "—"}</td>
                            <td style={{ ...td, cursor: "pointer" }} onClick={() => { setOpenId(open ? null : r.id); setConfirmingId(null); }}>{r.description}</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }} onClick={() => { setOpenId(open ? null : r.id); setConfirmingId(null); }}>{money(r.total_price)}</td>
                            <td style={{ ...td, textAlign: "center" }}>
                              <select
                                value={STATUS[r.status] ? r.status : "not_paid"}
                                onChange={(e) => setStatus(r, e.target.value)}
                                style={{ border: "none", borderRadius: 999, padding: "3px 6px", fontSize: 11, fontWeight: 700, background: st.bg, color: st.color, cursor: "pointer", appearance: "none", textAlign: "center" }}
                              >
                                {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
                              </select>
                            </td>
                          </tr>
                          {open && (
                            <tr>
                              <td colSpan={5} style={{ padding: "4px 6px 10px", borderBottom: "1px solid var(--line)", background: "var(--cream-2)" }}>
                                <div style={{ fontSize: 12, color: "var(--ink-soft)", marginBottom: 6 }}>
                                  ERF #{r.id}
                                  {r.requested_by ? ` · ${r.requested_by}` : ""}
                                  {r.status === "paid" && r.paid_date ? ` · paid ${fmtDate(r.paid_date)}` : ""}
                                  {r.notes ? ` · “${r.notes}”` : ""}
                                </div>
                                {confirmingId === r.id ? (
                                  <div style={{ fontSize: 12.5 }}>
                                    Delete this requisition?{" "}
                                    <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => remove(r.id)}>Yes</button>{"  "}
                                    <button className="link-btn" onClick={() => setConfirmingId(null)}>No</button>
                                  </div>
                                ) : (
                                  <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                                    {r.status === "paid" && (
                                      <label style={{ fontSize: 12.5, color: "var(--ink-soft)", display: "flex", gap: 6, alignItems: "center" }}>
                                        Paid from:
                                        <select value={r.paid_from || ""} onChange={(e) => setPaidFrom(r, e.target.value)} style={{ ...field, width: "auto", padding: "4px 8px" }}>
                                          <option value="">—</option>
                                          {BANKS.map((b) => <option key={b} value={b}>{b}</option>)}
                                        </select>
                                      </label>
                                    )}
                                    <button className="link-btn" onClick={() => openEdit(r)}>Edit</button>
                                    <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirmingId(r.id)}>Delete</button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
