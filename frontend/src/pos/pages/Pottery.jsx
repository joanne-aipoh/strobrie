import { useEffect, useRef, useState } from "react";
import { posApi } from "../posApi.js";
import { markPotteryBookingsSeen } from "../usePotteryAlerts.js";

function fmt(n) {
  return "₦" + Math.round(n).toLocaleString();
}

// What the pottery teacher is owed per head, by session price tier:
// public (₦15k) → ₦6k, private (₦20k) → ₦9k. No-shows pay nothing.
const TEACHER_RATE = { public: 6000, private: 9000 };
function teacherCut(b) {
  if (b.attendance === "no_show") return 0;
  return (TEACHER_RATE[b.session_type] || 0) * (b.seats || 1);
}

// Best-effort read a request's free-text preference into structured fields
// (date / time / group size / glaze) so "Book this" can prefill the form.
// Anything it can't parse is left blank for staff to fill.
const PARSE_MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function parseRequest(r, now = new Date()) {
  const pref = String(r.preferred || "").toLowerCase();
  const msg = String(r.message || "").toLowerCase();
  const all = pref + " · " + msg;
  const mRe = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
  let date = "";
  const m =
    pref.match(new RegExp("\\b(\\d{1,2})\\s*(?:st|nd|rd|th)?\\s+" + mRe)) ||
    pref.match(new RegExp("\\b" + mRe + "\\s+(\\d{1,2})\\b"));
  if (m) {
    let day, mon;
    if (/^\d/.test(m[1])) { day = +m[1]; mon = PARSE_MONTHS[m[2].slice(0, 3)]; }
    else { mon = PARSE_MONTHS[m[1].slice(0, 3)]; day = +m[2]; }
    if (day >= 1 && day <= 31 && mon != null) {
      let year = now.getFullYear();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      if (new Date(year, mon, day) < today) year += 1; // already past this year → next year
      date = `${year}-${String(mon + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  let time = "";
  if (/afternoon|evening/.test(pref)) time = "14:00";
  else if (/noon|midday/.test(pref)) time = "12:00";
  else if (/morning/.test(pref)) time = "10:00";
  const tm = pref.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (tm) {
    let h = +tm[1];
    if (tm[3] === "pm" && h < 12) h += 12;
    if (tm[3] === "am" && h === 12) h = 0;
    const hh = `${String(h).padStart(2, "0")}:00`;
    if (hh === "10:00" || hh === "12:00" || hh === "14:00") time = hh;
  }
  let seats = null;
  const pm =
    all.match(/(?:group size of|group of|party of|size of)\s*(\d{1,2})/) ||
    all.match(/\b(\d{1,2})\s*(?:people|pax|persons?|guests?|ppl)\b/);
  if (pm) seats = +pm[1];
  const glaze = /glaz/.test(all) && !/\b(no|without|non|not)[\s-]*glaz/.test(all);
  return { date, time, seats, glaze };
}

function slotStatus(s) {
  if (s.blocked) return { text: "Disabled", bg: "#f7dede", color: "#9c2626" };
  if (s.private_booked) return { text: "Private booked", bg: "#e7defb", color: "#5a37a8" };
  if (s.public_seats > 0) return { text: `${s.public_seats}/6 booked`, bg: "#dfeaf7", color: "#1d4f8c" };
  return { text: "Open", bg: "#eaf1e5", color: "#3b5b31" };
}

const TIME_LABELS = { "10:00": "10:00 AM", "12:00": "12:00 PM", "14:00": "2:00 PM" };

function dateLabel(iso) {
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });
}

function monthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-NG", { month: "long", year: "numeric" });
}

export default function PotteryAdmin() {
  const [slots, setSlots] = useState(null);
  const [bookings, setBookings] = useState(null);
  const [requests, setRequests] = useState(null);
  const [courses, setCourses] = useState([]);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(null); // "b<id>" | "r<id>"
  const [rescheduling, setRescheduling] = useState(null); // booking id being moved
  const [rsForm, setRsForm] = useState({ date: "", time: "" });
  const [showWalkin, setShowWalkin] = useState(false);
  const [walkin, setWalkin] = useState({ date: "", time: "", session_type: "public", seats: 1, name: "", phone: "", email: "", amount: "", fromRequestId: null, requestNote: "" });
  const walkinRef = useRef(null);
  const [showPots, setShowPots] = useState(false);
  const [notifying, setNotifying] = useState(null); // booking id being emailed
  const [payoutMonth, setPayoutMonth] = useState(""); // YYYY-MM for the teacher payout view
  const [marking, setMarking] = useState(null); // booking id whose attendance is updating

  function load() {
    return Promise.all([posApi.potteryOverview(), posApi.potteryBookings(), posApi.potteryRequests(), posApi.potteryCourses()])
      .then(([o, bk, r, cs]) => {
        setSlots(o);
        setBookings(bk);
        setRequests(r);
        setCourses(cs || []);
        // Viewing the page clears the "new bookings" badge on the Pottery tab.
        markPotteryBookingsSeen(bk);
      })
      .catch((e) => setError(e.message));
  }

  useEffect(() => {
    load();
  }, []);

  async function toggleBlock(s) {
    try {
      await posApi.potterySetBlock({ date: s.date, time_slot: s.time, blocked: !s.blocked });
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  // Disable (or re-enable) all of a day's slots in one tap.
  async function toggleDay(g) {
    const target = !g.slots.every((s) => s.blocked); // all blocked → enable; else disable
    try {
      await Promise.all(
        g.slots.map((s) => posApi.potterySetBlock({ date: s.date, time_slot: s.time, blocked: target })),
      );
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function handleRequest(id) {
    try {
      await posApi.potteryHandleRequest(id);
      await load();
      window.dispatchEvent(new Event("pottery-requests-changed"));
    } catch (e) {
      setError(e.message);
    }
  }

  function startReschedule(b, s) {
    setConfirming(null);
    // A booking for today isn't in the upcoming-dates list, so default the
    // picker to the first available future date rather than an unlisted value.
    const inUpcoming = slots.some((x) => x.date === s.date);
    setRsForm({ date: inUpcoming ? s.date : slots[0]?.date || s.date, time: s.time });
    setRescheduling(b.id);
  }

  const PRICE_PUBLIC = 15000;
  const PRICE_PRIVATE = 20000;
  const PRICE_GLAZE = 10000;
  // Per person for both session types: private is ₦20k pp, public ₦15k pp,
  // glaze ₦10k pp. Suggested only — staff can still edit the amount.
  const suggestAmount = (type, seats, glaze) => {
    const n = Number(seats) || 1;
    return (type === "private" ? PRICE_PRIVATE : PRICE_PUBLIC) * n + (glaze ? PRICE_GLAZE * n : 0);
  };

  function openWalkin() {
    setError("");
    setWalkin({
      date: new Date().toLocaleDateString("en-CA"), // today; staff can pick a past or future date
      time: timeOpts[0]?.time || "10:00",
      session_type: "public",
      seats: 1,
      glaze: false,
      name: "",
      phone: "",
      email: "",
      amount: String(PRICE_PUBLIC),
      fromRequestId: null,
      requestNote: "",
    });
    setShowWalkin(true);
  }

  // Turn a private-session request into a booking without re-typing the
  // customer's details. Prefills name/phone and defaults to Private; staff
  // still pick the date, time and confirm the amount.
  function bookFromRequest(r) {
    setError("");
    const p = parseRequest(r);
    const seats = p.seats && p.seats >= 1 ? p.seats : 1;
    const time = timeOpts.find((t) => t.time === p.time) ? p.time : timeOpts[0]?.time || "10:00";
    setWalkin({
      date: p.date || "",
      time,
      session_type: "private", // private request → takes the whole slot
      seats,
      glaze: p.glaze,
      name: r.customer_name || "",
      phone: r.customer_phone || "",
      email: r.customer_email || "",
      amount: String(suggestAmount("private", seats, p.glaze)),
      fromRequestId: r.id,
      requestNote: [r.preferred && `Wants: ${r.preferred}`, p.seats ? `Group of ${p.seats}` : "", r.message ? `“${r.message}”` : ""].filter(Boolean).join("  ·  "),
    });
    setShowWalkin(true);
    setTimeout(() => walkinRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  }

  async function addWalkin() {
    const w = walkin;
    if (!w.date || !w.time || !w.name.trim()) {
      setError("Fill in date, time and a name for the walk-in booking.");
      return;
    }
    try {
      await posApi.addPotteryWalkin({
        date: w.date,
        time_slot: w.time,
        session_type: w.session_type,
        seats: Number(w.seats) || 1,
        customer_name: w.name.trim(),
        customer_phone: w.phone.trim(),
        customer_email: w.email.trim(),
        amount: Number(w.amount) || 0,
        glaze: !!w.glaze,
      });
      // Booked straight from a request → mark that request handled too.
      if (w.fromRequestId) {
        try {
          await posApi.potteryHandleRequest(w.fromRequestId);
          window.dispatchEvent(new Event("pottery-requests-changed"));
        } catch {
          /* booking already saved; handled flag is a nicety */
        }
      }
      setShowWalkin(false);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function saveReschedule(id) {
    try {
      await posApi.reschedulePotteryBooking(id, { date: rsForm.date, time_slot: rsForm.time });
      setRescheduling(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  async function markAttendance(b, value) {
    if (marking) return;
    const next = b.attendance === value ? null : value; // tap again to clear
    setMarking(b.id);
    setError("");
    try {
      await posApi.potterySetAttendance(b.id, next);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setMarking(null);
    }
  }

  async function notifyReady(b) {
    if (notifying) return;
    setNotifying(b.id);
    setError("");
    try {
      await posApi.potteryNotifyReady(b.id);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setNotifying(null);
    }
  }

  async function delBooking(id) {
    try {
      await posApi.deletePotteryBooking(id);
      await load();
      setConfirming(null);
    } catch (e) {
      setError(e.message);
    }
  }

  async function delRequest(id) {
    try {
      await posApi.deletePotteryRequest(id);
      await load();
      setConfirming(null);
      window.dispatchEvent(new Event("pottery-requests-changed"));
    } catch (e) {
      setError(e.message);
    }
  }

  if (!slots || !bookings || !requests) return <p>Loading&hellip;</p>;

  // Group slots by date, preserving order.
  const byDate = [];
  slots.forEach((s) => {
    let g = byDate.find((x) => x.date === s.date);
    if (!g) {
      g = { date: s.date, label: s.label, slots: [] };
      byDate.push(g);
    }
    g.slots.push(s);
  });

  // Options for the reschedule pickers — every valid upcoming pottery date,
  // and the three fixed time slots (with their labels).
  const dateOpts = byDate.map((g) => ({ date: g.date, label: g.label }));
  const timeOpts = [];
  slots.forEach((s) => {
    if (!timeOpts.find((t) => t.time === s.time)) timeOpts.push({ time: s.time, label: s.time_label });
  });

  const openRequests = requests.filter((r) => r.status === "new");

  // Group paid bookings from today onward by date + slot (soonest first).
  // Built from the full bookings list — not the upcoming-slots overview — so a
  // booking for today still shows up to reschedule; past sessions drop off.
  const todayStr = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local
  const bookingGroups = [];
  [...bookings]
    .filter((b) => b.date >= todayStr)
    .sort((a, b) => `${a.date}${a.time_slot}`.localeCompare(`${b.date}${b.time_slot}`))
    .forEach((b) => {
      const key = `${b.date}-${b.time_slot}`;
      let g = bookingGroups.find((x) => x.key === key);
      if (!g) {
        g = {
          key,
          date: b.date,
          time: b.time_slot,
          label: dateLabel(b.date),
          time_label: TIME_LABELS[b.time_slot] || b.time_slot,
          bookings: [],
        };
        bookingGroups.push(g);
      }
      g.bookings.push(b);
    });
  const totalBooked = bookingGroups.reduce((n, g) => n + g.bookings.length, 0);

  // Past sessions with an email — candidates to notify "pots ready to collect".
  // No-shows are left out: they never made a pot, so there's nothing to collect.
  const pastPots = [...bookings]
    .filter((b) => b.date < todayStr && (b.customer_email || "").trim() && b.attendance !== "no_show")
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const pendingPots = pastPots.filter((b) => !b.pots_ready_at).length;

  // Monthly report across ALL paid bookings (grouped by session month).
  const monthly = {};
  bookings.forEach((b) => {
    const key = (b.date || "").slice(0, 7);
    if (!key) return;
    const m = monthly[key] || (monthly[key] = { month: key, count: 0, guests: 0, revenue: 0, pub: 0, priv: 0, teacher: 0 });
    m.count += 1;
    m.guests += b.seats || 0;
    m.revenue += b.amount || 0;
    m.teacher += teacherCut(b);
    if (b.session_type === "private") m.priv += 1;
    else m.pub += 1;
  });
  const months = Object.values(monthly).sort((a, b) => b.month.localeCompare(a.month));
  const reportTotal = months.reduce(
    (t, m) => ({ count: t.count + m.count, guests: t.guests + m.guests, revenue: t.revenue + m.revenue, teacher: t.teacher + m.teacher }),
    { count: 0, guests: 0, revenue: 0, teacher: 0 },
  );
  const todayKey = new Date().toLocaleDateString("en-CA").slice(0, 7);

  // Teacher payout — the selected month's sessions and what's owed.
  const activeMonth = payoutMonth || months[0]?.month || todayKey;
  const monthBookings = [...bookings]
    .filter((b) => (b.date || "").slice(0, 7) === activeMonth)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const monthOwed = monthBookings.reduce((n, b) => n + teacherCut(b), 0);
  const monthNoShows = monthBookings.filter((b) => b.attendance === "no_show").length;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0 }}>Pottery bookings ({totalBooked})</h3>
          <button className="link-btn" onClick={() => (showWalkin ? setShowWalkin(false) : openWalkin())}>
            {showWalkin ? "Cancel" : "+ Add walk-in"}
          </button>
        </div>
        {showWalkin && (
          <div ref={walkinRef} style={{ background: "var(--cream-2)", borderRadius: 8, padding: 12, margin: "10px 0" }}>
            <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 8 }}>
              {walkin.fromRequestId
                ? `Booking ${walkin.name || "this request"} — check the date, time and amount below.`
                : "Record a session booked & paid in person at the café."}
            </div>
            {walkin.fromRequestId && walkin.requestNote && (
              <div style={{ fontSize: 12.5, color: "var(--rust-dark)", background: "#fff", border: "1px solid var(--line)", borderRadius: 6, padding: "7px 9px", marginBottom: 10 }}>
                📋 {walkin.requestNote}
              </div>
            )}
            <div className="form-grid">
              <div className="form-field">
                <label>Date</label>
                <input
                  type="date"
                  value={walkin.date}
                  onChange={(e) => setWalkin((w) => ({ ...w, date: e.target.value }))}
                />
              </div>
              <div className="form-field">
                <label>Time</label>
                <select value={walkin.time} onChange={(e) => setWalkin((w) => ({ ...w, time: e.target.value }))}>
                  {timeOpts.map((t) => (
                    <option key={t.time} value={t.time}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Session</label>
                <select
                  value={walkin.session_type}
                  onChange={(e) =>
                    setWalkin((w) => ({ ...w, session_type: e.target.value, amount: String(suggestAmount(e.target.value, w.seats, w.glaze)) }))
                  }
                >
                  <option value="public">Public (per person)</option>
                  <option value="private">Private (whole slot)</option>
                </select>
              </div>
              <div className="form-field">
                <label>People</label>
                <select
                  value={walkin.seats}
                  onChange={(e) => setWalkin((w) => ({ ...w, seats: e.target.value, amount: String(suggestAmount(w.session_type, e.target.value, w.glaze)) }))}
                >
                  {Array.from({ length: walkin.session_type === "private" ? 10 : 6 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>{n} {n === 1 ? "person" : "people"}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={!!walkin.glaze}
                    onChange={(e) =>
                      setWalkin((w) => ({ ...w, glaze: e.target.checked, amount: String(suggestAmount(w.session_type, w.seats, e.target.checked)) }))
                    }
                  />
                  Glaze firing (+₦10,000/item)
                </label>
              </div>
              <div className="form-field">
                <label>Name</label>
                <input type="text" value={walkin.name} onChange={(e) => setWalkin((w) => ({ ...w, name: e.target.value }))} placeholder="Customer name" />
              </div>
              <div className="form-field">
                <label>Phone (optional)</label>
                <input type="text" value={walkin.phone} onChange={(e) => setWalkin((w) => ({ ...w, phone: e.target.value }))} placeholder="e.g. 0803..." />
              </div>
              <div className="form-field">
                <label>Email (optional)</label>
                <input type="email" value={walkin.email} onChange={(e) => setWalkin((w) => ({ ...w, email: e.target.value }))} placeholder="name@email.com" />
              </div>
              <div className="form-field">
                <label>Amount paid (₦)</label>
                <input type="number" min="0" value={walkin.amount} onChange={(e) => setWalkin((w) => ({ ...w, amount: e.target.value }))} />
              </div>
            </div>
            <button className="log-btn" style={{ marginTop: 10 }} onClick={addWalkin}>
              Save booking
            </button>
          </div>
        )}
        {bookingGroups.length === 0 ? (
          <div className="empty-note">No bookings yet.</div>
        ) : (
          bookingGroups.map((s) => (
            <div key={s.key} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <strong>{s.label} · {s.time_label}</strong>
              {s.bookings.map((b) => (
                <div key={b.id} style={{ marginTop: 4 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, color: "var(--ink-soft)" }}>
                      {b.customer_name} — {b.session_type === "private" ? `private${b.seats > 1 ? ` · ${b.seats} people` : ""}` : `${b.seats} ${b.seats === 1 ? "person" : "people"}`}
                      {b.customer_phone ? ` · ${b.customer_phone}` : ""}
                      {b.glaze ? (
                        <span style={{ marginLeft: 6, background: "#fff2e0", color: "#8a5428", fontWeight: 700, fontSize: 11, padding: "2px 7px", borderRadius: 999 }}>
                          🎨 Glaze
                        </span>
                      ) : null}
                    </span>
                    {confirming === `b${b.id}` ? (
                      <span style={{ fontSize: 12.5, whiteSpace: "nowrap" }}>
                        Delete?{" "}
                        <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => delBooking(b.id)}>Yes</button>
                        {"  "}
                        <button className="link-btn" onClick={() => setConfirming(null)}>No</button>
                      </span>
                    ) : rescheduling === b.id ? null : (
                      <span style={{ display: "flex", gap: 12, whiteSpace: "nowrap" }}>
                        <button className="link-btn" onClick={() => startReschedule(b, s)}>Reschedule</button>
                        <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirming(`b${b.id}`)}>Delete</button>
                      </span>
                    )}
                  </div>
                  {rescheduling === b.id && (
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                      <span style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>Move to:</span>
                      <select
                        value={rsForm.date}
                        onChange={(e) => setRsForm((f) => ({ ...f, date: e.target.value }))}
                        style={{ padding: "4px 8px", borderRadius: 8, fontSize: 13 }}
                      >
                        {dateOpts.map((d) => (
                          <option key={d.date} value={d.date}>{d.label}</option>
                        ))}
                      </select>
                      <select
                        value={rsForm.time}
                        onChange={(e) => setRsForm((f) => ({ ...f, time: e.target.value }))}
                        style={{ padding: "4px 8px", borderRadius: 8, fontSize: 13 }}
                      >
                        {timeOpts.map((t) => (
                          <option key={t.time} value={t.time}>{t.label}</option>
                        ))}
                      </select>
                      <button className="link-btn" style={{ fontWeight: 700 }} onClick={() => saveReschedule(b.id)}>Save</button>
                      <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setRescheduling(null)}>Cancel</button>
                      <span style={{ fontSize: 11.5, color: "var(--ink-soft)", flexBasis: "100%" }}>
                        The customer is emailed the new time when you save.
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="panel">
        <h3>Course enrolments{courses.length > 0 ? ` (${courses.length})` : ""}</h3>
        {courses.length === 0 ? (
          <div className="empty-note">No course enrolments yet.</div>
        ) : (
          courses.map((c) => (
            <div key={c.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
              <strong>{c.customer_name}</strong>{" "}
              <span style={{ background: "#efe6fb", color: "#5a37a8", fontWeight: 700, fontSize: 11.5, padding: "2px 8px", borderRadius: 999 }}>
                {c.weeks}-week · {c.sessions} sessions
              </span>
              <div style={{ fontSize: 13, color: "var(--ink-soft)", marginTop: 3 }}>
                Starts {new Date(c.start_date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })} ·{" "}
                {TIME_LABELS[c.time_slot] || c.time_slot} · Tue/Fri/Sat
                {c.customer_phone ? ` · ${c.customer_phone}` : ""} · {fmt(c.amount)}
              </div>
            </div>
          ))
        )}
      </div>

      {pastPots.length > 0 && (
        <div className="panel">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <h3 style={{ margin: 0 }}>Pots ready to notify {pendingPots > 0 && <span className="reason-tag">{pendingPots} to email</span>}</h3>
            <button className="link-btn" onClick={() => setShowPots((v) => !v)}>{showPots ? "Hide" : "Show"}</button>
          </div>
          {showPots && (
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 8 }}>
                Past sessions with an email on file. Tap <strong>Email: pots ready</strong> to let the customer know their pieces are ready to collect.
              </div>
              {pastPots.map((b) => (
                <div key={b.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                  <div style={{ fontSize: 13 }}>
                    <strong>{b.customer_name}</strong>
                    <span style={{ color: "var(--ink-soft)" }}>
                      {" · "}{dateLabel(b.date)}
                      {b.glaze ? " · 🎨 glaze" : ""}
                    </span>
                    <div style={{ fontSize: 12, color: "var(--ink-soft)" }}>{b.customer_email}</div>
                  </div>
                  {b.pots_ready_at ? (
                    <span style={{ fontSize: 12.5, color: "var(--rust-dark)", whiteSpace: "nowrap" }}>
                      ✓ Emailed {new Date(b.pots_ready_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}{" "}
                      <button className="link-btn" disabled={notifying === b.id} style={{ fontSize: 12 }} onClick={() => notifyReady(b)}>resend</button>
                    </span>
                  ) : (
                    <button className="log-btn" disabled={notifying === b.id} style={{ whiteSpace: "nowrap" }} onClick={() => notifyReady(b)}>
                      {notifying === b.id ? "Sending…" : "✉️ Email: pots ready"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Teacher payout</h3>
          {months.length > 0 && (
            <select value={activeMonth} onChange={(e) => setPayoutMonth(e.target.value)} style={{ padding: "4px 8px", borderRadius: 8, fontSize: 13 }}>
              {months.map((m) => (
                <option key={m.month} value={m.month}>{monthLabel(m.month)}</option>
              ))}
            </select>
          )}
        </div>
        {monthBookings.length === 0 ? (
          <div className="empty-note">No sessions this month.</div>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "baseline", gap: 10, margin: "8px 0 4px" }}>
              <span style={{ fontSize: 26, fontWeight: 800, color: "var(--rust-dark)" }}>{fmt(monthOwed)}</span>
              <span style={{ fontSize: 12.5, color: "var(--ink-soft)" }}>owed to the teacher{monthNoShows > 0 ? ` · ${monthNoShows} no-show${monthNoShows === 1 ? "" : "s"} excluded` : ""}</span>
            </div>
            <div style={{ fontSize: 11.5, color: "var(--ink-soft)", marginBottom: 8 }}>
              Public ₦{TEACHER_RATE.public.toLocaleString()} / Private ₦{TEACHER_RATE.private.toLocaleString()} per person. Mark no-shows so they're left out.
            </div>
            {monthBookings.map((b) => {
              const cut = teacherCut(b);
              const noShow = b.attendance === "no_show";
              return (
                <div key={b.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "7px 0", borderBottom: "1px solid var(--line)", opacity: noShow ? 0.6 : 1 }}>
                  <div style={{ fontSize: 13 }}>
                    <strong style={noShow ? { textDecoration: "line-through" } : undefined}>{b.customer_name}</strong>
                    <span style={{ color: "var(--ink-soft)" }}>
                      {" · "}{dateLabel(b.date)}{" · "}
                      {b.session_type === "private" ? "private" : "public"} · {b.seats} {b.seats === 1 ? "person" : "people"}
                    </span>
                    <div style={{ fontSize: 12, color: noShow ? "var(--ink-soft)" : "var(--rust-dark)", fontWeight: 600 }}>
                      {noShow ? "No-show — ₦0" : `Teacher: ${fmt(cut)}`}
                    </div>
                  </div>
                  <span style={{ display: "flex", gap: 6, whiteSpace: "nowrap" }}>
                    <button
                      className="link-btn"
                      disabled={marking === b.id}
                      style={{ fontWeight: b.attendance === "show" ? 700 : 400, color: b.attendance === "show" ? "#1e7d34" : "var(--ink-soft)" }}
                      onClick={() => markAttendance(b, "show")}
                    >
                      ✓ Showed
                    </button>
                    <button
                      className="link-btn"
                      disabled={marking === b.id}
                      style={{ fontWeight: noShow ? 700 : 400, color: noShow ? "var(--danger)" : "var(--ink-soft)" }}
                      onClick={() => markAttendance(b, "no_show")}
                    >
                      ✗ No-show
                    </button>
                  </span>
                </div>
              );
            })}
          </>
        )}
      </div>

      <div className="panel">
        <h3>Monthly report</h3>
        {months.length === 0 ? (
          <div className="empty-note">No bookings yet.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--ink-soft)", textAlign: "left" }}>
                  <th style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)" }}>Month</th>
                  <th style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)", textAlign: "center" }}>Guests</th>
                  <th style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)", textAlign: "right" }}>Revenue</th>
                  <th style={{ padding: "6px 8px", borderBottom: "1px solid var(--line)", textAlign: "right" }}>Teacher</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month}>
                    <td style={{ padding: "7px 8px", borderBottom: "1px solid var(--line)" }}>
                      {monthLabel(m.month)}
                      {m.month === todayKey && <span style={{ fontSize: 11, color: "var(--ink-soft)" }}> · so far</span>}
                    </td>
                    <td style={{ padding: "7px 8px", borderBottom: "1px solid var(--line)", textAlign: "center" }}>{m.guests}</td>
                    <td style={{ padding: "7px 8px", borderBottom: "1px solid var(--line)", textAlign: "right", fontWeight: 600 }}>{fmt(m.revenue)}</td>
                    <td style={{ padding: "7px 8px", borderBottom: "1px solid var(--line)", textAlign: "right", color: "var(--rust-dark)" }}>{fmt(m.teacher)}</td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700 }}>
                  <td style={{ padding: "8px" }}>Total</td>
                  <td style={{ padding: "8px", textAlign: "center" }}>{reportTotal.guests}</td>
                  <td style={{ padding: "8px", textAlign: "right" }}>{fmt(reportTotal.revenue)}</td>
                  <td style={{ padding: "8px", textAlign: "right", color: "var(--rust-dark)" }}>{fmt(reportTotal.teacher)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <h3>Private session requests {openRequests.length > 0 && `(${openRequests.length} new)`}</h3>
        {requests.length === 0 ? (
          <div className="empty-note">No requests yet.</div>
        ) : (
          requests.map((r) => (
            <div
              key={r.id}
              style={{ padding: "10px 0", borderBottom: "1px solid var(--line)", opacity: r.status === "handled" ? 0.55 : 1 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <div>
                  <strong>{r.customer_name}</strong> · {r.customer_phone} · {r.customer_email}
                  <div style={{ fontSize: 13, color: "var(--rust-dark)", marginTop: 2 }}>Wants: {r.preferred}</div>
                  {r.message && <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: 2 }}>“{r.message}”</div>}
                  {r.created_at && (
                    <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 3 }}>
                      Received{" "}
                      {new Date(r.created_at).toLocaleString("en-GB", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </div>
                  )}
                </div>
                <span style={{ display: "flex", gap: 10, alignItems: "center", whiteSpace: "nowrap" }}>
                  <button className="link-btn" style={{ fontWeight: 700, color: "var(--rust-dark)" }} onClick={() => bookFromRequest(r)}>
                    Book this →
                  </button>
                  {r.status === "new" ? (
                    <button className="link-btn" onClick={() => handleRequest(r.id)}>
                      Mark handled
                    </button>
                  ) : (
                    <span className="reason-tag">Handled</span>
                  )}
                  {confirming === `r${r.id}` ? (
                    <span style={{ fontSize: 12.5 }}>
                      Delete?{" "}
                      <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => delRequest(r.id)}>Yes</button>
                      {"  "}
                      <button className="link-btn" onClick={() => setConfirming(null)}>No</button>
                    </span>
                  ) : (
                    <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => setConfirming(`r${r.id}`)}>Delete</button>
                  )}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="panel">
        <h3>Pottery — upcoming slots</h3>
        <p style={{ fontSize: 12.5, color: "var(--ink-soft)", marginTop: -6 }}>
          Disable a slot to hide it from the website (e.g. when the space has an event). Public holds 6; a private booking takes the whole slot.
        </p>
        {byDate.length === 0 ? (
          <div className="empty-note">No upcoming slots.</div>
        ) : (
          byDate.map((g) => (
            <div key={g.date} style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 6 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{g.label}</div>
                <button
                  className="link-btn"
                  style={g.slots.every((s) => s.blocked) ? undefined : { color: "var(--rust-dark)" }}
                  onClick={() => toggleDay(g)}
                >
                  {g.slots.every((s) => s.blocked) ? "Enable whole day" : "Disable whole day"}
                </button>
              </div>
              {g.slots.map((s) => {
                const st = slotStatus(s);
                return (
                  <div
                    key={s.time}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      flexWrap: "wrap",
                      padding: "8px 0",
                      borderBottom: "1px solid var(--line)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                      <strong style={{ minWidth: 72 }}>{s.time_label}</strong>
                      <span style={{ fontSize: 11.5, padding: "2px 9px", borderRadius: 999, background: st.bg, color: st.color, fontWeight: 600 }}>
                        {st.text}
                      </span>
                      {s.bookings.length > 0 && (
                        <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>
                          {s.bookings.map((b) => `${b.customer_name} (${b.session_type === "private" ? "private" : b.seats + "p"})`).join(", ")}
                        </span>
                      )}
                    </div>
                    <button className="link-btn" onClick={() => toggleBlock(s)} style={s.blocked ? undefined : { color: "var(--rust-dark)" }}>
                      {s.blocked ? "Enable" : "Disable"}
                    </button>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>
    </>
  );
}
