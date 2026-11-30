import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePosAuth } from "../PosAuthContext.jsx";
import { posApi } from "../posApi.js";
import { posPath } from "../posBase.js";

function fmt(n) {
  return "₦" + Math.round(n).toLocaleString();
}

export default function Events() {
  const { currentStaff, canManageOps } = usePosAuth();
  const navigate = useNavigate();
  const [events, setEvents] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showPast, setShowPast] = useState(false);

  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [capacity, setCapacity] = useState("");
  const [description, setDescription] = useState("");
  const [costBudget, setCostBudget] = useState("");
  const [published, setPublished] = useState(false);
  // "paid" = ticket tiers, "free" = free registration, "info" = details only, no sign-up
  const [entryType, setEntryType] = useState("paid");
  const [imageFile, setImageFile] = useState(null);
  const [tiers, setTiers] = useState([{ name: "General", price: "", qty: "", online_purchasable: true }]);
  const [error, setError] = useState("");

  useEffect(() => {
    posApi.listEvents().then(setEvents);
  }, []);

  function addTierRow() {
    setTiers((prev) => [...prev, { name: "", price: "", qty: "", online_purchasable: true }]);
  }
  function removeTierRow(idx) {
    setTiers((prev) => prev.filter((_, i) => i !== idx));
  }
  function updateTier(idx, field, value) {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, [field]: value } : t)));
  }

  async function createEvent() {
    if (!name.trim()) {
      setError("Enter an event name.");
      return;
    }
    if (!date) {
      setError("Pick a date.");
      return;
    }
    // Info-only = no tickets at all. Free = one free "Admission" tier.
    // Paid = the tier editor.
    let cleanTiers;
    if (entryType === "info") {
      cleanTiers = [];
    } else if (entryType === "free") {
      cleanTiers = [{ name: "Free entry", price: 0, qty: 0, online_purchasable: true }];
    } else {
      cleanTiers = tiers
        .filter((t) => t.name.trim())
        .map((t) => ({
          name: t.name.trim(),
          price: parseFloat(t.price) || 0,
          qty: parseInt(t.qty) || 0,
          online_purchasable: t.online_purchasable,
        }));
      if (cleanTiers.length === 0) {
        setError("Add at least one ticket tier with a name, or choose Free / Info only.");
        return;
      }
    }
    try {
      let event = await posApi.createEvent({
        staff_id: currentStaff.id,
        name: name.trim(),
        date,
        time: time || null,
        capacity: entryType === "info" ? null : capacity ? parseInt(capacity) : null,
        description: description.trim() || null,
        cost_budget: parseFloat(costBudget) || 0,
        published,
        info_only: entryType === "info",
        tiers: cleanTiers,
      });
      if (imageFile) {
        try {
          event = await posApi.uploadEventImage(event.id, imageFile);
        } catch {
          /* image optional — don't block the event on an upload hiccup */
        }
      }
      setEvents((prev) => [...prev, event]);
      setName("");
      setDate("");
      setTime("");
      setCapacity("");
      setDescription("");
      setCostBudget("");
      setPublished(false);
      setEntryType("paid");
      setImageFile(null);
      setTiers([{ name: "General", price: "", qty: "", online_purchasable: true }]);
      setShowCreate(false);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }

  if (!events) return <p>Loading&hellip;</p>;

  const todayIso = new Date().toLocaleDateString("en-CA"); // local YYYY-MM-DD
  const upcoming = [...events]
    .filter((e) => (e.date || "") >= todayIso)
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  const past = [...events]
    .filter((e) => (e.date || "") < todayIso)
    .sort((a, b) => (b.date || "").localeCompare(a.date || "")); // most recent first

  const eventCard = (ev, isPast) => (
    <div className="event-card" key={ev.id} onClick={() => navigate(posPath(`/events/${ev.id}`))} style={isPast ? { opacity: 0.6 } : undefined}>
      {ev.image_url && (
        <img
          src={ev.image_url}
          alt={ev.name}
          style={{ width: "100%", maxHeight: 140, objectFit: "cover", borderRadius: 8, marginBottom: 8 }}
        />
      )}
      <h4 style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {ev.name}
        <span className={`checkin-badge ${ev.published ? "in" : "out"}`}>
          {ev.published ? "Live" : "Draft"}
        </span>
        {isPast && <span className="reason-tag">Past</span>}
      </h4>
      <div className="meta">
        {ev.date}
        {ev.time ? ` · ${ev.time}` : ""}
        {ev.info_only
          ? " · Info only"
          : ` · ${ev.tickets_sold} ticket${ev.tickets_sold === 1 ? "" : "s"} sold${ev.capacity ? ` / ${ev.capacity} capacity` : ""}`}
      </div>
      <div>
        {ev.info_only ? (
          <span className="tier-chip">No sign-up — details only</span>
        ) : (
          ev.tiers.map((t) => (
            <span className="tier-chip" key={t.id}>
              {t.name} · {fmt(t.price)}
            </span>
          ))
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="panel">
        <h3>Events</h3>
        {upcoming.length === 0 && past.length === 0 ? (
          <div className="empty-note">No events yet.</div>
        ) : (
          <>
            {upcoming.length === 0 && (
              <div className="empty-note">No upcoming events.</div>
            )}
            {upcoming.map((ev) => eventCard(ev, false))}
            {past.length > 0 && (
              <button
                className="link-btn"
                style={{ marginTop: 6, color: "var(--ink-soft)" }}
                onClick={() => setShowPast((v) => !v)}
              >
                {showPast ? "Hide" : "Show"} past events ({past.length})
              </button>
            )}
            {showPast && past.map((ev) => eventCard(ev, true))}
          </>
        )}
        {canManageOps && (
          <button className="link-btn" style={{ marginTop: 10 }} onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? "Cancel" : "+ Create event"}
          </button>
        )}
      </div>

      {showCreate && (
        <div className="panel">
          <h3>New event</h3>
          <div className="form-grid">
            <div className="form-field">
              <label>Event name</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Book Club Night" />
            </div>
            <div className="form-field">
              <label>Date</label>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="form-field">
              <label>Time</label>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
            {entryType !== "info" && (
              <div className="form-field">
                <label>Capacity (optional)</label>
                <input type="number" min="0" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="e.g. 40" />
              </div>
            )}
            <div className="form-field full">
              <label>Description</label>
              <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's the event about?" />
            </div>
            <div className="form-field">
              <label>Cost budget (₦)</label>
              <input type="number" min="0" value={costBudget} onChange={(e) => setCostBudget(e.target.value)} placeholder="Staff, decor, performer fees..." />
            </div>
            <div className="form-field full">
              <label>Event image (optional)</label>
              <input type="file" accept="image/*" onChange={(e) => setImageFile(e.target.files?.[0] || null)} />
              {imageFile && <div style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 4 }}>Selected: {imageFile.name}</div>}
            </div>
            <div className="form-field full">
              <label>Entry type</label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                {[
                  ["paid", "Paid tickets", "Guests pay online. Set ticket tiers below."],
                  ["free", "Free entry", "Guests register online with no payment. Capacity still applies."],
                  ["info", "Info only — no sign-up", "Just show the event details and photo on the website. No tickets, no registration."],
                ].map(([val, title, hint]) => (
                  <label key={val} style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 14, color: "var(--ink)", cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="entryType"
                      checked={entryType === val}
                      onChange={() => setEntryType(val)}
                      style={{ width: 16, height: 16, flexShrink: 0, margin: "2px 0 0" }}
                    />
                    <span>
                      {title}
                      <span style={{ display: "block", fontSize: 12, color: "var(--ink-soft)" }}>{hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="form-field full">
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--ink)", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                  style={{ width: 16, height: 16, flexShrink: 0, margin: 0 }}
                />
                <span>Publish to the website now</span>
              </label>
              <p style={{ fontSize: 12, color: "var(--ink-soft)", margin: "4px 0 0 24px" }}>
                Leave unchecked to save as a draft — it stays hidden from the public Events page until you publish it.
              </p>
            </div>
          </div>
          {entryType === "paid" && (
          <div style={{ marginTop: 12 }}>
            <label style={{ display: "block", fontSize: 12, color: "var(--ink-soft)", marginBottom: 6 }}>Ticket tiers</label>
            {tiers.map((t, i) => (
              <div className="tier-row" key={i}>
                <input type="text" placeholder="Tier name" value={t.name} onChange={(e) => updateTier(i, "name", e.target.value)} />
                <input
                  type="number"
                  min="0"
                  placeholder="Price (₦)"
                  value={t.price}
                  onChange={(e) => updateTier(i, "price", e.target.value)}
                  style={{ maxWidth: 120 }}
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Qty (0=unlimited)"
                  value={t.qty}
                  onChange={(e) => updateTier(i, "qty", e.target.value)}
                  style={{ maxWidth: 150 }}
                />
                <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, whiteSpace: "nowrap" }}>
                  <input
                    type="checkbox"
                    checked={t.online_purchasable}
                    onChange={(e) => updateTier(i, "online_purchasable", e.target.checked)}
                  />
                  Sell online
                </label>
                {tiers.length > 1 && (
                  <button className="remove-btn" onClick={() => removeTierRow(i)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
            <button className="link-btn" onClick={addTierRow}>
              + Add another tier
            </button>
            <p style={{ fontSize: 12, color: "var(--ink-soft)", marginTop: 6 }}>
              Uncheck "Sell online" for tiers too expensive or risky to sell unattended (e.g. a multi-session pack) —
              you can still sell those in person here, they just won't show on the public booking page.
            </p>
          </div>
          )}
          {error && <div className="error-text" style={{ marginTop: 8 }}>{error}</div>}
          <button className="log-btn" onClick={createEvent}>
            Create event
          </button>
        </div>
      )}
    </>
  );
}
