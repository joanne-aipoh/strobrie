import { Fragment, useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";
import { usePosAuth } from "../PosAuthContext.jsx";

// Suggestions from the OPEX sheet's Aux lists — editable (datalist), not fixed.
const DEPTS = ["Hot Kitchen", "Bakery", "Drinks", "Front Office", "General", "Joanne"];

// Matches the Excel's Payment Status column.
const STATUS = {
  not_paid: { label: "Not paid", bg: "#fde0e0", color: "#9c2626" },
  pending: { label: "Pending", bg: "#d9e8fb", color: "#1d5fa8" },
  paid: { label: "Paid", bg: "#dff0e0", color: "#1e7d34" },
};
const STATUS_ORDER = ["not_paid", "pending", "paid"];

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff", boxSizing: "border-box" };
const monthArrow = {
  width: 34, height: 34, borderRadius: "50%", border: "1px solid var(--line)",
  background: "#fff", color: "var(--rust)", fontSize: 18, fontWeight: 700, lineHeight: 1,
  cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center",
  padding: 0, boxShadow: "0 1px 2px rgba(0,0,0,0.06)",
};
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
function thisMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function shiftMonth(key, delta) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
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
  const [month, setMonth] = useState(thisMonthKey()); // which month is in view
  const [carrying, setCarrying] = useState(false);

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
    return m;
  }, [rows]);

  const monthItems = useMemo(() => {
    const list = (byMonth[month] || []).slice();
    list.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.id - a.id);
    return list;
  }, [byMonth, month]);
  const monthTotal = monthItems.reduce((s, r) => s + (r.total_price || 0), 0);
  const sumByStatus = (st) => monthItems.filter((r) => r.status === st).reduce((s, r) => s + (r.total_price || 0), 0);
  const monthPaid = sumByStatus("paid");
  const monthNotPaid = sumByStatus("not_paid");
  const monthPending = sumByStatus("pending");

  // Items that can be carried to the next month: anything not yet paid.
  const carryItems = monthItems.filter((r) => r.status === "pending" || r.status === "not_paid");

  async function carryOver() {
    const next = shiftMonth(month, 1);
    const newDate = next + "-01";
    if (carryItems.length === 0) return;
    if (!window.confirm(`Move ${carryItems.length} unpaid requisition${carryItems.length === 1 ? "" : "s"} to ${monthLabel(next)}?`)) return;
    setCarrying(true);
    setError("");
    try {
      for (const r of carryItems) {
        await posApi.updateRequisition(r.id, { date: newDate });
      }
      await load();
      setOpenId(null);
      setConfirmingId(null);
      setMonth(next);
    } catch (e) {
      setError(e.message);
    } finally {
      setCarrying(false);
    }
  }

  const pendingCount = (rows || []).filter((r) => r.status === "pending").length;
  const notPaidCount = (rows || []).filter((r) => r.status === "not_paid").length;

  if (rows === null) return <p>Loading&hellip;</p>;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      <div className="panel" style={{ paddingTop: 14, paddingBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0 }}>
            Requisitions
            {pendingCount > 0 && <span className="reason-tag" style={{ marginLeft: 8, background: STATUS.pending.bg, color: STATUS.pending.color }}>{pendingCount} pending</span>}
            {notPaidCount > 0 && <span className="reason-tag" style={{ marginLeft: 8, background: STATUS.not_paid.bg, color: STATUS.not_paid.color }}>{notPaidCount} not paid</span>}
          </h3>
          <button className="log-btn" style={{ whiteSpace: "nowrap", width: "auto", marginTop: 0 }} onClick={() => (showForm ? setShowForm(false) : openNew())}>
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

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button style={monthArrow} aria-label="Previous month"
              onClick={() => { setMonth(shiftMonth(month, -1)); setOpenId(null); setConfirmingId(null); }}>‹</button>
            <h3 style={{ margin: 0, minWidth: 150, textAlign: "center" }}>{monthLabel(month)}</h3>
            <button style={monthArrow} aria-label="Next month"
              onClick={() => { setMonth(shiftMonth(month, 1)); setOpenId(null); setConfirmingId(null); }}>›</button>
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ink-soft)", fontWeight: 700, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
            <span style={{ color: STATUS.paid.color }}>{money(monthPaid)} paid</span>
            <span style={{ color: STATUS.pending.color }}>{money(monthPending)} pending</span>
            <span style={{ color: STATUS.not_paid.color }}>{money(monthNotPaid)} not paid</span>
            <span style={{ color: "var(--ink)" }}>{money(monthTotal)} total</span>
          </div>
        </div>

        {carryItems.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            <button className="link-btn" style={{ fontWeight: 700 }} disabled={carrying} onClick={carryOver}>
              {carrying ? "Moving…" : `↪ Carry ${carryItems.length} unpaid to ${monthLabel(shiftMonth(month, 1))}`}
            </button>
          </div>
        )}

        {monthItems.length === 0 ? (
          <div className="empty-note">No requisitions in {monthLabel(month)}.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--ink-soft)", textAlign: "left" }}>
                  <th style={th}>Date</th>
                  <th style={th}>Requested by</th>
                  <th style={th}>Vendor</th>
                  <th style={th}>Description</th>
                  <th style={{ ...th, textAlign: "right" }}>Amount</th>
                  <th style={{ ...th, textAlign: "center" }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {monthItems.map((r) => {
                  const st = STATUS[r.status] || STATUS.not_paid;
                  const open = openId === r.id;
                  const toggle = () => { setOpenId(open ? null : r.id); setConfirmingId(null); };
                  return (
                    <Fragment key={r.id}>
                      <tr style={{ background: open ? "var(--cream-2)" : "transparent" }}>
                        <td style={{ ...td, whiteSpace: "nowrap", cursor: "pointer" }} onClick={toggle}>{fmtShort(r.date)}</td>
                        <td style={{ ...td, cursor: "pointer" }} onClick={toggle}>{r.requested_by || "—"}</td>
                        <td style={{ ...td, cursor: "pointer" }} onClick={toggle}>{r.vendor_name || "—"}</td>
                        <td style={{ ...td, cursor: "pointer" }} onClick={toggle}>{r.description}</td>
                        <td style={{ ...td, textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer" }} onClick={toggle}>{money(r.total_price)}</td>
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
                          <td colSpan={6} style={{ padding: "4px 6px 10px", borderBottom: "1px solid var(--line)", background: "var(--cream-2)" }}>
                            <div style={{ fontSize: 12, color: "var(--ink-soft)", marginBottom: 6 }}>
                              ERF #{r.id}
                              {r.status === "paid" && r.paid_date ? ` · paid ${fmtDate(r.paid_date)}` : ""}
                            </div>
                            {r.notes && (
                              <div style={{ fontSize: 12.5, color: "var(--ink)", marginBottom: 8, lineHeight: 1.6 }}>
                                {r.notes.includes("×") ? (
                                  <><span style={{ fontWeight: 700, color: "var(--ink-soft)" }}>Items: </span>{r.notes}</>
                                ) : (
                                  <span style={{ color: "var(--ink-soft)" }}>“{r.notes}”</span>
                                )}
                              </div>
                            )}
                            {confirmingId === r.id ? (
                              <div style={{ fontSize: 12.5 }}>
                                Delete this requisition?{" "}
                                <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => remove(r.id)}>Yes</button>{"  "}
                                <button className="link-btn" onClick={() => setConfirmingId(null)}>No</button>
                              </div>
                            ) : (
                              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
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
        )}
      </div>
    </>
  );
}
