import { useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";

const SPACES = ["Front lawn", "Indoor space", "Green Patio", "Other"];
// Standard hire fees — auto-filled when a space is picked (still editable).
const SPACE_FEES = { "Green Patio": 150000, "Front lawn": 200000, "Indoor space": 350000 };
const HFIA = [
  { key: "na", label: "—" },
  { key: "pending", label: "HFIA: pending" },
  { key: "approved", label: "HFIA: approved" },
];
const HFIA_BADGE = {
  pending: { bg: "#fde4d0", color: "#b3500a", label: "HFIA pending" },
  approved: { bg: "#dff0e0", color: "#1e7d34", label: "HFIA ✓" },
};
const STATUS_TINT = {
  inquired: { bg: "#e9edf2", color: "#566072" },     // slate — just an enquiry
  invoice_sent: { bg: "#fdecd0", color: "#9a6612" }, // amber — invoice out, awaiting
  deposited: { bg: "#d9e8fb", color: "#1d5fa8" },    // blue — part paid
  paid: { bg: "#dff0e0", color: "#1e7d34" },         // green — paid in full
  free: { bg: "#ece2fb", color: "#6b43b8" },         // purple — free event
};
const STATUS_OPTS = [
  { key: "inquired", label: "Inquired" },
  { key: "invoice_sent", label: "Invoice Sent" },
  { key: "deposited", label: "Deposited" },
  { key: "paid", label: "Paid" },
  { key: "free", label: "Free Event" },
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function money(n) {
  return "₦" + Math.round(n || 0).toLocaleString("en-NG");
}
function fmtDate(d) {
  return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
function monthKey(d) {
  return d.slice(0, 7);
}
function monthLabel(key) {
  return new Date(key + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
function isoLocal(dt) {
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}
function timeRange(a, b) {
  if (!a && !b) return "";
  const t = (x) => {
    if (!x) return "";
    const [h, m] = x.split(":").map(Number);
    const ap = h >= 12 ? "PM" : "AM";
    const h12 = h % 12 || 12;
    return `${h12}:${String(m).padStart(2, "0")} ${ap}`;
  };
  return a && b ? `${t(a)} – ${t(b)}` : t(a) || t(b);
}

const BLANK = {
  date: "", client_name: "", phone: "", event_type: "", space: "Front lawn",
  hfia_approved: "na", guest_count: "", start_time: "", end_time: "",
  space_fee: "200000", deposit_paid: "", status: "inquired", notes: "",
};

function toForm(r) {
  return {
    date: r.date || "",
    client_name: r.client_name || "",
    phone: r.phone || "",
    event_type: r.event_type || "",
    space: SPACES.includes(r.space) ? r.space : (r.space ? "Other" : "Front lawn"),
    spaceOther: SPACES.includes(r.space) ? "" : r.space || "",
    hfia_approved: r.hfia_approved || "na",
    guest_count: r.guest_count ?? "",
    start_time: r.start_time || "",
    end_time: r.end_time || "",
    space_fee: r.space_fee ?? "",
    deposit_paid: r.deposit_paid ?? "",
    status: r.status || "inquired",
    notes: r.notes || "",
  };
}

function toPayload(f) {
  const space = f.space === "Other" ? (f.spaceOther || "").trim() : f.space;
  return {
    date: f.date,
    client_name: f.client_name.trim(),
    phone: f.phone.trim(),
    event_type: f.event_type.trim(),
    space,
    hfia_approved: f.hfia_approved,
    guest_count: f.guest_count === "" ? null : Number(f.guest_count),
    start_time: f.start_time || null,
    end_time: f.end_time || null,
    space_fee: f.space_fee === "" ? 0 : Number(f.space_fee),
    deposit_paid: f.deposit_paid === "" ? 0 : Number(f.deposit_paid),
    status: f.status,
    notes: f.notes.trim() || null,
  };
}

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff" };

export default function SpaceBookings() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);

  const [view, setView] = useState("calendar"); // calendar | list
  const todayIso = isoLocal(new Date());
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [selected, setSelected] = useState(todayIso);
  const [showSummary, setShowSummary] = useState(false);

  useEffect(() => {
    posApi.spaceBookings().then(setRows).catch((e) => setError(e.message));
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fee = Number(form.space_fee || 0);
  const dep = Number(form.deposit_paid || 0);
  // Paid / Free → settled; otherwise fee minus deposit.
  const formBalance = form.status === "paid" || form.status === "free" ? 0 : Math.max(fee - dep, 0);

  const byDate = useMemo(() => {
    const m = {};
    (rows || []).forEach((r) => { (m[r.date] = m[r.date] || []).push(r); });
    return m;
  }, [rows]);

  function openAdd(dateIso) {
    setForm({ ...BLANK, date: dateIso || selected || todayIso });
    setEditingId(null);
    setShowForm(true);
  }
  function openEdit(r) {
    setForm(toForm(r));
    setEditingId(r.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setError("");
  }

  async function save() {
    if (!form.date) { setError("Pick a date."); return; }
    setSaving(true); setError("");
    try {
      const payload = toPayload(form);
      if (editingId) {
        const updated = await posApi.updateSpaceBooking(editingId, payload);
        setRows((rs) => rs.map((r) => (r.id === editingId ? updated : r)));
      } else {
        const created = await posApi.addSpaceBooking(payload);
        setRows((rs) => [created, ...rs]);
        setSelected(payload.date);
      }
      closeForm();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function quickStatus(r, status) {
    try {
      const updated = await posApi.updateSpaceBooking(r.id, { ...toPayload(toForm(r)), status });
      setRows((rs) => rs.map((x) => (x.id === r.id ? updated : x)));
    } catch (e) { setError(e.message); }
  }

  async function remove(id) {
    try {
      await posApi.deleteSpaceBooking(id);
      setRows((rs) => rs.filter((r) => r.id !== id));
      setConfirmingId(null);
    } catch (e) { setError(e.message); }
  }

  // --- calendar grid ---
  const weeks = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const lead = (first.getDay() + 6) % 7; // Monday = 0
    const start = new Date(first);
    start.setDate(first.getDate() - lead);
    const cells = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      cells.push(d);
    }
    // trim a trailing all-next-month week if unused
    const rowsArr = [];
    for (let i = 0; i < 42; i += 7) rowsArr.push(cells.slice(i, i + 7));
    while (rowsArr.length > 5 && rowsArr[rowsArr.length - 1].every((d) => d.getMonth() !== cursor.getMonth())) rowsArr.pop();
    return rowsArr;
  }, [cursor]);

  const monthCount = (rows || []).filter((r) => monthKey(r.date) === isoLocal(cursor).slice(0, 7)).length;

  const months = useMemo(() => {
    const map = {};
    (rows || []).forEach((r) => {
      const k = monthKey(r.date);
      if (!map[k]) map[k] = { key: k, count: 0, fee: 0, deposit: 0, balance: 0 };
      map[k].count += 1;
      map[k].fee += r.space_fee || 0;
      map[k].deposit += r.deposit_paid || 0;
      map[k].balance += r.balance_due || 0;
    });
    return Object.values(map).sort((a, b) => b.key.localeCompare(a.key));
  }, [rows]);

  const selectedList = (byDate[selected] || []).slice().sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));

  if (!rows) return <div className="panel"><p>Loading&hellip;</p></div>;

  return (
    <div className="panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>Space bookings ({rows.length})</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <div style={{ display: "flex", background: "var(--cream-2)", borderRadius: 999, padding: 2 }}>
            {["calendar", "list"].map((v) => (
              <button key={v} onClick={() => setView(v)}
                style={{
                  border: "none", borderRadius: 999, padding: "5px 12px", fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                  background: view === v ? "#fff" : "transparent", color: view === v ? "var(--ink)" : "var(--ink-soft)",
                  boxShadow: view === v ? "0 1px 3px rgba(0,0,0,0.12)" : "none",
                }}>
                {v === "calendar" ? "Calendar" : "List"}
              </button>
            ))}
          </div>
          {!showForm && <button className="log-btn" onClick={() => openAdd()}>+ Add</button>}
        </div>
      </div>

      {error && <div className="error-text" style={{ marginTop: 8 }}>{error}</div>}

      {showForm && (
        <div className="panel" style={{ background: "var(--cream-2)", boxShadow: "none", margin: "12px 0" }}>
          <h4 style={{ marginTop: 0 }}>{editingId ? "Edit booking" : "New booking"}</h4>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <div><label style={label}>Date *</label><input type="date" value={form.date} onChange={set("date")} style={field} /></div>
            <div><label style={label}>Client name</label><input value={form.client_name} onChange={set("client_name")} style={field} placeholder="Name" /></div>
            <div><label style={label}>Phone</label><input value={form.phone} onChange={set("phone")} style={field} placeholder="0803…" /></div>
            <div><label style={label}>Event type</label><input value={form.event_type} onChange={set("event_type")} style={field} placeholder="Wedding, Pop up…" /></div>
            <div>
              <label style={label}>Space</label>
              <select value={form.space} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, space: v, space_fee: SPACE_FEES[v] != null ? String(SPACE_FEES[v]) : f.space_fee })); }} style={field}>{SPACES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
            </div>
            {form.space === "Other" && (
              <div><label style={label}>Space name</label><input value={form.spaceOther || ""} onChange={set("spaceOther")} style={field} placeholder="Which space?" /></div>
            )}
            <div>
              <label style={label}>HFIA approved</label>
              <select value={form.hfia_approved} onChange={set("hfia_approved")} style={field}>{HFIA.map((h) => <option key={h.key} value={h.key}>{h.label}</option>)}</select>
            </div>
            <div><label style={label}>Guest count</label><input type="number" min="0" value={form.guest_count} onChange={set("guest_count")} style={field} placeholder="—" /></div>
            <div><label style={label}>Start time</label><input type="time" value={form.start_time} onChange={set("start_time")} style={field} /></div>
            <div><label style={label}>End time</label><input type="time" value={form.end_time} onChange={set("end_time")} style={field} /></div>
            <div><label style={label}>Space fee (₦)</label><input type="number" min="0" value={form.space_fee} onChange={set("space_fee")} style={field} placeholder="0" /></div>
            <div><label style={label}>Deposit paid (₦)</label><input type="number" min="0" value={form.deposit_paid} onChange={set("deposit_paid")} style={field} placeholder="0" /></div>
            <div><label style={label}>Balance due</label><div style={{ ...field, background: "var(--cream)", fontWeight: 700, color: "var(--rust-dark)" }}>{money(formBalance)}</div></div>
            <div>
              <label style={label}>Payment status</label>
              <select value={form.status} onChange={set("status")} style={field}>{STATUS_OPTS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <label style={label}>Notes</label>
            <textarea value={form.notes} onChange={set("notes")} style={{ ...field, minHeight: 56, resize: "vertical" }} placeholder="Anything to remember…" />
          </div>
          <div style={{ marginTop: 12, display: "flex", gap: 10 }}>
            <button className="log-btn" onClick={save} disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Add booking"}</button>
            <button className="link-btn" onClick={closeForm}>Cancel</button>
          </div>
        </div>
      )}

      {view === "calendar" ? (
        <>
          {/* month nav */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "14px 0 10px" }}>
            <button className="link-btn" onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() - 1, 1))}>‹ Prev</button>
            <div style={{ textAlign: "center" }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{cursor.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>
              <button className="link-btn" style={{ fontSize: 12 }} onClick={() => { const d = new Date(); setCursor(new Date(d.getFullYear(), d.getMonth(), 1)); setSelected(todayIso); }}>Today</button>
            </div>
            <button className="link-btn" onClick={() => setCursor((c) => new Date(c.getFullYear(), c.getMonth() + 1, 1))}>Next ›</button>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink-soft)", textAlign: "center", marginTop: -6, marginBottom: 8 }}>
            {monthCount} booking{monthCount === 1 ? "" : "s"} this month
          </div>

          {/* weekday header */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 4 }}>
            {WEEKDAYS.map((w) => (
              <div key={w} style={{ textAlign: "center", fontSize: 11, fontWeight: 700, color: "var(--ink-soft)", textTransform: "uppercase", letterSpacing: 0.5 }}>{w}</div>
            ))}
          </div>

          {/* grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
            {weeks.flat().map((d) => {
              const iso = isoLocal(d);
              const inMonth = d.getMonth() === cursor.getMonth();
              const dayRows = byDate[iso] || [];
              const isToday = iso === todayIso;
              const isSel = iso === selected;
              return (
                <button
                  key={iso}
                  onClick={() => inMonth && setSelected(iso)}
                  style={{
                    textAlign: "left", cursor: inMonth ? "pointer" : "default", minHeight: 62, padding: 5,
                    border: isSel ? "2px solid var(--rust)" : "1px solid var(--line)", borderRadius: 8,
                    background: inMonth ? (isToday ? "var(--cream)" : "#fff") : "transparent",
                    opacity: inMonth ? 1 : 0.35, display: "flex", flexDirection: "column", gap: 2, overflow: "hidden",
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: isToday ? 800 : 600, color: isToday ? "var(--rust-dark)" : "var(--ink)" }}>{d.getDate()}</div>
                  {inMonth && dayRows.slice(0, 2).map((r) => {
                    const t = STATUS_TINT[r.status] || STATUS_TINT.inquired;
                    return (
                      <div key={r.id} style={{ background: t.bg, color: t.color, borderRadius: 4, padding: "1px 4px", fontSize: 10.5, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {r.event_type || r.client_name || r.space || "Booking"}
                      </div>
                    );
                  })}
                  {inMonth && dayRows.length > 2 && (
                    <div style={{ fontSize: 10, color: "var(--ink-soft)", fontWeight: 700 }}>+{dayRows.length - 2} more</div>
                  )}
                </button>
              );
            })}
          </div>

          {/* selected-day detail */}
          <div style={{ marginTop: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <strong style={{ fontSize: 14 }}>{fmtDate(selected)}</strong>
              <button className="link-btn" onClick={() => openAdd(selected)}>+ Add on this day</button>
            </div>
            {selectedList.length === 0 ? (
              <div className="empty-note">No bookings on this day.</div>
            ) : (
              selectedList.map((r) => (
                <BookingCard key={r.id} r={r} onEdit={openEdit} onStatus={quickStatus} confirmingId={confirmingId} setConfirmingId={setConfirmingId} onRemove={remove} />
              ))
            )}
          </div>
        </>
      ) : (
        <ListView rows={rows} todayIso={todayIso} onEdit={openEdit} onStatus={quickStatus} confirmingId={confirmingId} setConfirmingId={setConfirmingId} onRemove={remove} />
      )}

      {/* monthly summary (collapsible) */}
      {months.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <button className="link-btn" style={{ fontWeight: 700 }} onClick={() => setShowSummary((s) => !s)}>
            {showSummary ? "▾" : "▸"} Monthly summary
          </button>
          {showSummary && (
            <div style={{ overflowX: "auto", marginTop: 8 }}>
              <table className="log-table" style={{ fontSize: 13.5 }}>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th style={{ textAlign: "right" }}>Bookings</th>
                    <th style={{ textAlign: "right" }}>Fees</th>
                    <th style={{ textAlign: "right" }}>Deposits in</th>
                    <th style={{ textAlign: "right" }}>Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.key}>
                      <td>{monthLabel(m.key)}</td>
                      <td style={{ textAlign: "right" }}>{m.count}</td>
                      <td style={{ textAlign: "right" }}>{money(m.fee)}</td>
                      <td style={{ textAlign: "right" }}>{money(m.deposit)}</td>
                      <td style={{ textAlign: "right", color: m.balance > 0 ? "var(--rust-dark)" : "inherit" }}>{money(m.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ListView({ rows, todayIso, onEdit, onStatus, confirmingId, setConfirmingId, onRemove }) {
  const upcoming = rows.filter((r) => r.date >= todayIso).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const past = rows.filter((r) => r.date < todayIso).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  if (rows.length === 0) return <div className="empty-note" style={{ marginTop: 12 }}>No bookings yet.</div>;
  return (
    <div style={{ marginTop: 12 }}>
      {upcoming.length > 0 && <SectionLabel>Upcoming</SectionLabel>}
      {upcoming.map((r) => <BookingCard key={r.id} r={r} onEdit={onEdit} onStatus={onStatus} confirmingId={confirmingId} setConfirmingId={setConfirmingId} onRemove={onRemove} />)}
      {past.length > 0 && <SectionLabel>Past</SectionLabel>}
      {past.map((r) => <BookingCard key={r.id} r={r} past onEdit={onEdit} onStatus={onStatus} confirmingId={confirmingId} setConfirmingId={setConfirmingId} onRemove={onRemove} />)}
    </div>
  );
}

function SectionLabel({ children }) {
  return (
    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", color: "var(--ink-soft)", margin: "14px 0 8px" }}>{children}</div>
  );
}

function BookingCard({ r, past, onEdit, onStatus, confirmingId, setConfirmingId, onRemove }) {
  const tint = STATUS_TINT[r.status] || STATUS_TINT.inquired;
  const hfia = HFIA_BADGE[r.hfia_approved];
  return (
    <div className="panel" style={{ background: "var(--cream-2)", boxShadow: "none", marginBottom: 10, opacity: past ? 0.72 : 1 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
        <div>
          <strong style={{ fontSize: 15, color: "var(--rust-dark)" }}>{fmtDate(r.date)}</strong>
          {r.start_time && <span style={{ fontSize: 13, color: "var(--ink-soft)", marginLeft: 8 }}>{timeRange(r.start_time, r.end_time)}</span>}
        </div>
        <select value={r.status} onChange={(e) => onStatus(r, e.target.value)}
          style={{ background: tint.bg, color: tint.color, border: "none", borderRadius: 999, padding: "5px 12px", fontWeight: 700, fontSize: 12.5, cursor: "pointer" }}>
          {STATUS_OPTS.map((s) => <option key={s.key} value={s.key} style={{ background: "#fff", color: "var(--ink)" }}>{s.label}</option>)}
        </select>
      </div>
      <div style={{ fontSize: 14.5, marginTop: 4, fontWeight: 600 }}>
        {r.client_name || <span style={{ color: "var(--ink-soft)", fontWeight: 400 }}>(no name)</span>}
        {r.phone && <a href={`tel:${r.phone}`} style={{ color: "var(--rust-dark)", fontWeight: 400, fontSize: 13.5, marginLeft: 8 }}>{r.phone}</a>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 6, fontSize: 13.5, alignItems: "center" }}>
        {r.event_type && <span><span style={{ color: "var(--ink-soft)" }}>Event:</span> {r.event_type}</span>}
        {r.space && <span><span style={{ color: "var(--ink-soft)" }}>Space:</span> <strong>{r.space}</strong></span>}
        {r.guest_count != null && <span><span style={{ color: "var(--ink-soft)" }}>Guests:</span> {r.guest_count}</span>}
        {hfia && <span style={{ background: hfia.bg, color: hfia.color, borderRadius: 999, padding: "2px 9px", fontWeight: 700, fontSize: 12 }}>{hfia.label}</span>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", marginTop: 8, fontSize: 13.5 }}>
        <span><span style={{ color: "var(--ink-soft)" }}>Fee:</span> <strong>{money(r.space_fee)}</strong></span>
        <span><span style={{ color: "var(--ink-soft)" }}>Deposit:</span> {money(r.deposit_paid)}</span>
        <span><span style={{ color: "var(--ink-soft)" }}>Balance:</span> <strong style={{ color: r.balance_due > 0 ? "var(--rust-dark)" : "#1e7d34" }}>{money(r.balance_due)}</strong></span>
      </div>
      {r.notes && <div style={{ fontSize: 13, color: "var(--rust-dark)", marginTop: 6 }}>Notes: “{r.notes}”</div>}
      <div style={{ marginTop: 8, textAlign: "right" }}>
        {confirmingId === r.id ? (
          <span style={{ fontSize: 12.5 }}>
            Delete this booking?{" "}
            <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => onRemove(r.id)}>Yes, delete</button>
            {"   "}
            <button className="link-btn" onClick={() => setConfirmingId(null)}>Cancel</button>
          </span>
        ) : (
          <>
            <button className="link-btn" onClick={() => onEdit(r)}>Edit</button>
            {"   "}
            <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirmingId(r.id)}>Delete</button>
          </>
        )}
      </div>
    </div>
  );
}
