import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useCart } from "../CartContext.jsx";
import { shopApi } from "../shopApi.js";
import { shopOrigin, shopPath } from "../shopBase.js";
import { areaOptionsFor, deliveryFeeFor } from "../deliveryAreas.js";
import { whatsappLink } from "../../whatsapp.js";
import { CAKE_CATEGORIES, needs48hNotice } from "../cakeCategories.js";
import { formatRequestedAt } from "../formatRequestedAt.js";
import { track } from "../../metaPixel.js";

function fmt(n) {
  return `₦${n.toLocaleString("en-NG")}`;
}

function formatFlavorBreakdown(breakdown) {
  return Object.entries(breakdown)
    .map(([label, qty]) => `${qty} ${label}`)
    .join(", ");
}

const todayStr = () => new Date().toISOString().slice(0, 10);
// Whole cakes need 48 hours' notice — earliest valid date is two days out.
const cakeEarliestStr = () => {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  return d.toISOString().slice(0, 10);
};

// Riders/staff stop deliveries at 5pm most days, but 2pm on Sundays (the
// cafe closes early then). Mirrors the cutoffs in
// backend/app/routers/shop_orders.py. Pickup has no such cutoff.
const DELIVERY_CUTOFF_HOUR = 17;
const SUNDAY_DELIVERY_CUTOFF_HOUR = 14;
const DELIVERY_START_HOUR = 11; // deliveries run 11am until the cutoff
const SUNDAY = 0; // JS getDay(): Sunday = 0

function cutoffHourForDate(date) {
  return date.getDay() === SUNDAY ? SUNDAY_DELIVERY_CUTOFF_HOUR : DELIVERY_CUTOFF_HOUR;
}

function cutoffLabel(hour) {
  if (hour === 12) return "12pm";
  return hour > 12 ? `${hour - 12}pm` : `${hour}am`;
}

function isAfterDeliveryCutoff(date) {
  return date.getHours() >= cutoffHourForDate(date);
}

// "YYYY-MM-DD" -> a local Date at midnight, for reading the weekday.
function dateFromStr(str) {
  return new Date(`${str}T00:00`);
}

const DRAFT_KEY = "strobrie-checkout-draft";
const DEFAULT_FORM = {
  customer_name: "",
  customer_email: "",
  customer_phone: "",
  fulfillment_method: "",
  delivery_address: "",
  delivery_area: "",
  gift_note: "",
  customer_notes: "",
  timing_choice: "asap",
  requested_date: "",
  requested_time: "",
  loyalty_phone: "",
  redeem_points: "",
};

// So a customer who navigates away or refreshes mid-checkout by mistake
// doesn't have to retype their name, address, etc. from scratch.
function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? { ...DEFAULT_FORM, ...JSON.parse(raw) } : DEFAULT_FORM;
  } catch {
    return DEFAULT_FORM;
  }
}

export default function Checkout() {
  const { items, subtotal } = useCart();
  const [form, setForm] = useState(loadDraft);
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [loyalty, setLoyalty] = useState({ status: "idle", points: 0, nairaPerPoint: 1, minRedeem: 0, error: "" });

  useEffect(() => {
    if (!items.length) return;
    track("InitiateCheckout", {
      content_ids: items.map((i) => String(i.productId)),
      content_type: "product",
      num_items: items.reduce((n, i) => n + i.qty, 0),
      value: subtotal,
      currency: "NGN",
    });
    // Once per visit to checkout, not on every cart edit made from here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
    } catch {
      // localStorage unavailable — the draft just won't survive a refresh
    }
  }, [form]);

  async function checkLoyaltyPoints() {
    if (!form.loyalty_phone.trim()) return;
    setLoyalty({ status: "checking", points: 0, nairaPerPoint: 1, error: "" });
    try {
      const result = await shopApi.lookupLoyaltyPoints(form.loyalty_phone.trim());
      setLoyalty({ status: "found", points: result.points, nairaPerPoint: result.naira_per_point, minRedeem: result.min_redeem || 0, error: "" });
    } catch (err) {
      setLoyalty({ status: "not-found", points: 0, nairaPerPoint: 1, error: err.message });
    }
  }

  // Whole cakes go by car, everything smaller by bike — chosen automatically,
  // not by the customer.
  const hasCakeItem = items.some((i) => CAKE_CATEGORIES.includes(i.category));
  const deliveryMethod = hasCakeItem ? "car" : "bike";
  // Cakes, cheesecakes AND cupcakes are made to order and need 48 hours' notice.
  const needsLeadTime = items.some(needs48hNotice);

  const canRedeem = loyalty.status === "found" && loyalty.points >= loyalty.minRedeem;
  const redeemPoints = canRedeem ? Math.max(0, Math.min(Number(form.redeem_points) || 0, loyalty.points)) : 0;
  const discount = Math.min(redeemPoints * loyalty.nairaPerPoint, subtotal);
  const deliveryFee =
    form.fulfillment_method === "delivery" ? deliveryFeeFor(deliveryMethod, form.delivery_area) : 0;
  const total = subtotal - discount + deliveryFee;

  const isDelivery = form.fulfillment_method === "delivery";
  // The cutoff depends on the delivery day: 2pm Sundays, 5pm otherwise.
  const scheduledCutoffHour =
    form.timing_choice === "scheduled" && form.requested_date
      ? cutoffHourForDate(dateFromStr(form.requested_date))
      : cutoffHourForDate(new Date());
  const activeCutoffLabel = cutoffLabel(scheduledCutoffHour);
  const asapBlockedByCutoff =
    isDelivery &&
    form.timing_choice === "asap" &&
    (isAfterDeliveryCutoff(new Date()) || new Date().getHours() < DELIVERY_START_HOUR);
  const scheduledAfterCutoff =
    isDelivery &&
    form.timing_choice === "scheduled" &&
    form.requested_time &&
    Number(form.requested_time.split(":")[0]) >= scheduledCutoffHour;
  const scheduledBeforeStart =
    isDelivery &&
    form.timing_choice === "scheduled" &&
    form.requested_time &&
    Number(form.requested_time.split(":")[0]) < DELIVERY_START_HOUR;

  // Whole cakes/cheesecakes are made to order — no ASAP, and "today" isn't
  // far enough ahead either. Mirrors the backend's own check in
  // shop_orders.py, which is the authoritative one.
  const cakeNeedsMoreNotice =
    needsLeadTime &&
    (form.timing_choice === "asap" || (form.timing_choice === "scheduled" && form.requested_date < cakeEarliestStr()));

  useEffect(() => {
    if (needsLeadTime && form.timing_choice === "asap") {
      setForm((f) => ({ ...f, timing_choice: "scheduled" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsLeadTime]);

  if (items.length === 0) return <Navigate to={shopPath("/cart")} replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.fulfillment_method) {
      setError("Please choose pickup or delivery.");
      return;
    }
    if (scheduledBeforeStart || (asapBlockedByCutoff && new Date().getHours() < DELIVERY_START_HOUR)) {
      setError("Delivery runs from 11am. Please pick a time between 11am and the cutoff, or choose pickup.");
      return;
    }
    if (asapBlockedByCutoff || scheduledAfterCutoff) {
      setError(`Delivery runs 11am–${activeCutoffLabel} — please pick a time in that window, or choose pickup.`);
      return;
    }
    if (cakeNeedsMoreNotice) {
      setError(
        "Cakes, cheesecakes and cupcakes need at least 48 hours' notice — please choose a date two days from now or later, or call/WhatsApp us for a sooner order."
      );
      return;
    }
    setStatus("submitting");
    setError("");
    try {
      let requested_at = null;
      if (form.timing_choice === "scheduled" && form.requested_date) {
        const time = form.requested_time || "09:00";
        requested_at = new Date(`${form.requested_date}T${time}`).toISOString();
      }
      const result = await shopApi.checkout({
        customer_name: form.customer_name,
        customer_email: form.customer_email,
        customer_phone: form.customer_phone,
        fulfillment_method: form.fulfillment_method,
        delivery_address: form.fulfillment_method === "delivery" ? form.delivery_address : null,
        delivery_area: form.fulfillment_method === "delivery" ? form.delivery_area : null,
        delivery_method: form.fulfillment_method === "delivery" ? deliveryMethod : null,
        gift_note: form.fulfillment_method === "delivery" ? form.gift_note : null,
        customer_notes: form.customer_notes.trim() || null,
        requested_at,
        loyalty_phone: loyalty.status === "found" ? form.loyalty_phone.trim() : null,
        redeem_points: redeemPoints,
        items: items.map((i) => ({
          product_id: i.productId,
          qty: i.qty,
          inscription: i.inscription,
          design_notes: i.designNotes,
          flavor_breakdown: i.flavorBreakdown,
          addons: i.addons,
        })),
        callback_url: `${shopOrigin()}/order-confirmation`,
      });
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        // localStorage unavailable — nothing to clean up
      }
      window.location.href = result.authorization_url;
    } catch (err) {
      setError(err.message);
      setStatus("idle");
    }
  }

  // Builds a pre-filled WhatsApp message for customers who'd rather order by
  // chatting than pay online — same cart, sent as a readable order request
  // instead of going through Paystack. Nothing is submitted to the backend
  // here; staff take it from there in the chat.
  function buildWhatsAppOrderMessage() {
    const lines = ["Hi Strobrie! I'd like to order:"];
    for (const item of items) {
      let line = `- ${item.qty} × ${item.name} — ${fmt(item.price * item.qty)}`;
      if (item.inscription) line += ` (Inscription: "${item.inscription}")`;
      if (item.designNotes) line += ` (Color: "${item.designNotes}")`;
      if (item.addons) line += ` (Add-ons: "${item.addons}")`;
      if (item.flavorBreakdown) line += ` (${formatFlavorBreakdown(item.flavorBreakdown)})`;
      lines.push(line);
    }
    lines.push(`Total: ${fmt(total)}`);
    lines.push("");
    lines.push(`Name: ${form.customer_name || "—"}`);
    lines.push(`Phone: ${form.customer_phone || "—"}`);
    lines.push(`Fulfillment: ${form.fulfillment_method === "delivery" ? "Delivery" : "Pickup"}`);
    if (form.fulfillment_method === "delivery" && form.delivery_address) {
      lines.push(`Delivery address: ${form.delivery_address}${form.delivery_area ? ` (${form.delivery_area})` : ""}`);
      if (deliveryFee > 0) {
        lines.push(`${deliveryMethod === "car" ? "Car" : "Bike"} delivery fee: ${fmt(deliveryFee)}`);
      }
    }
    lines.push(
      `When: ${
        form.timing_choice === "asap"
          ? "As soon as possible"
          : form.requested_date
          ? formatRequestedAt(`${form.requested_date}T${form.requested_time || "09:00"}`)
          : "—"
      }`
    );
    if (form.customer_notes.trim()) lines.push(`Notes: ${form.customer_notes.trim()}`);
    return lines.join("\n");
  }

  return (
    <section className="section">
      <div className="container form-grid">
        <div className="form-card" style={{ order: 2 }}>
          <h2>Checkout Details</h2>
          <form className="contact-form" onSubmit={handleSubmit}>
            <input
              type="text"
              placeholder="Your name"
              required
              value={form.customer_name}
              onChange={(e) => setForm({ ...form, customer_name: e.target.value })}
            />
            <input
              type="email"
              placeholder="Email"
              required
              value={form.customer_email}
              onChange={(e) => setForm({ ...form, customer_email: e.target.value })}
            />
            <input
              type="text"
              placeholder="Phone"
              required
              value={form.customer_phone}
              onChange={(e) => setForm({ ...form, customer_phone: e.target.value })}
            />
            <select
              className="fulfillment-select"
              required
              value={form.fulfillment_method}
              onChange={(e) => setForm({ ...form, fulfillment_method: e.target.value })}
            >
              <option value="" disabled>
                Pickup or delivery?
              </option>
              <option value="pickup">Pickup at the cafe</option>
              <option value="delivery">Delivery</option>
            </select>
            {form.fulfillment_method === "delivery" && (
              <>
                <textarea
                  placeholder="Delivery address"
                  required
                  rows={3}
                  value={form.delivery_address}
                  onChange={(e) => setForm({ ...form, delivery_address: e.target.value })}
                />
                <div>
                  <label style={{ display: "block", fontSize: 13, color: "var(--color-text-soft, #6b6b6b)", marginBottom: 6 }}>
                    Ordering for someone else? Add a note card (optional)
                  </label>
                  <textarea
                    placeholder={'e.g. "Happy Birthday! - Love, Joanne"'}
                    rows={3}
                    maxLength={300}
                    value={form.gift_note}
                    onChange={(e) => setForm({ ...form, gift_note: e.target.value })}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 13, color: "var(--color-text-soft, #6b6b6b)", marginBottom: 6 }}>
                    Which part of Abuja are you in?
                  </label>
                  <select
                    required
                    value={form.delivery_area}
                    onChange={(e) => setForm({ ...form, delivery_area: e.target.value })}
                  >
                    <option value="" disabled>
                      Select your area
                    </option>
                    {areaOptionsFor(deliveryMethod).map(({ name, fee }) => (
                      <option key={name} value={name}>
                        {name} — {fmt(fee)}
                      </option>
                    ))}
                  </select>
                  <p className="form-note" style={{ margin: "6px 0 0" }}>
                    We only deliver within these areas — for anywhere else, please choose pickup.
                  </p>
                </div>
              </>
            )}
            <div>
              <label style={{ display: "block", fontSize: 13, color: "var(--color-text-soft, #6b6b6b)", marginBottom: 6 }}>
                When do you want it?
              </label>
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: form.timing_choice === "scheduled" ? 8 : 0 }}>
                <button
                  type="button"
                  className="button"
                  disabled={needsLeadTime}
                  style={{
                    flex: 1,
                    padding: "0.45rem 0.5rem",
                    fontSize: 12.5,
                    whiteSpace: "nowrap",
                    background: form.timing_choice === "asap" ? "var(--color-hot-pink-dark)" : "var(--color-bg)",
                    color: form.timing_choice === "asap" ? "#fff" : "var(--color-text)",
                    border: "1px solid rgba(0,0,0,0.15)",
                  }}
                  onClick={() => setForm({ ...form, timing_choice: "asap" })}
                >
                  As soon as possible
                </button>
                <button
                  type="button"
                  className="button"
                  style={{
                    flex: 1,
                    padding: "0.45rem 0.5rem",
                    fontSize: 12.5,
                    whiteSpace: "nowrap",
                    background: form.timing_choice === "scheduled" ? "var(--color-hot-pink-dark)" : "var(--color-bg)",
                    color: form.timing_choice === "scheduled" ? "#fff" : "var(--color-text)",
                    border: "1px solid rgba(0,0,0,0.15)",
                  }}
                  onClick={() => setForm({ ...form, timing_choice: "scheduled" })}
                >
                  Schedule for later
                </button>
              </div>
              {form.timing_choice === "scheduled" && (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <input
                    type="date"
                    required
                    min={needsLeadTime ? cakeEarliestStr() : todayStr()}
                    value={form.requested_date}
                    onChange={(e) => setForm({ ...form, requested_date: e.target.value })}
                    style={{ flex: 1 }}
                  />
                  <input
                    type="time"
                    required
                    min={isDelivery ? "11:00" : undefined}
                    max={isDelivery ? `${String(scheduledCutoffHour).padStart(2, "0")}:00` : undefined}
                    value={form.requested_time}
                    onChange={(e) => setForm({ ...form, requested_time: e.target.value })}
                    style={{ flex: 1 }}
                  />
                </div>
              )}
              {isDelivery && (
                <p className="form-note" style={{ margin: "6px 0 0" }}>
                  Delivery runs 11am–5pm (11am–2pm on Sundays).
                </p>
              )}
              {needsLeadTime && (
                <p className="form-note" style={{ margin: "6px 0 0" }}>
                  Cakes, cheesecakes &amp; cupcakes need at least 48 hours' notice — pick a date two days from now
                  or later. Need it sooner?{" "}
                  <a
                    href={whatsappLink("Hi Strobrie! I'd like to order a cake sooner than 48 hours — is that possible?")}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    WhatsApp us
                  </a>
                  .
                </p>
              )}
              {(asapBlockedByCutoff || scheduledAfterCutoff || scheduledBeforeStart) && (
                <p className="form-error" style={{ margin: "6px 0 0" }}>
                  {scheduledBeforeStart || (asapBlockedByCutoff && new Date().getHours() < DELIVERY_START_HOUR)
                    ? "Delivery starts at 11am — please pick a time from 11am, or switch to pickup."
                    : asapBlockedByCutoff
                    ? `It's past ${activeCutoffLabel} — please schedule a delivery time earlier, or switch to pickup.`
                    : `Delivery runs 11am–${activeCutoffLabel} — please pick a time in that window.`}
                </p>
              )}
              {cakeNeedsMoreNotice && form.requested_date && (
                <p className="form-error" style={{ margin: "6px 0 0" }}>
                  Please pick a date two days from now or later for cakes, cheesecakes or cupcakes.
                </p>
              )}
            </div>
            <div>
              <label style={{ display: "block", fontSize: 13, color: "var(--color-text-soft, #6b6b6b)", marginBottom: 6 }}>
                Anything else we should know? (optional)
              </label>
              <textarea
                placeholder="Special requests, allergies, or anything else for us"
                rows={3}
                maxLength={500}
                value={form.customer_notes}
                onChange={(e) => setForm({ ...form, customer_notes: e.target.value })}
              />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 13, color: "var(--color-text-soft, #6b6b6b)", marginBottom: 6 }}>
                Strobrie Loyalty — spend points on this order (optional)
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "flex-end" }}>
                <input
                  type="text"
                  placeholder="Loyalty phone number"
                  value={form.loyalty_phone}
                  onChange={(e) => {
                    setForm({ ...form, loyalty_phone: e.target.value });
                    setLoyalty({ status: "idle", points: 0, nairaPerPoint: 1, error: "" });
                  }}
                  style={{ flex: "1 1 200px" }}
                />
                <button
                  type="button"
                  className="button button-ghost"
                  disabled={loyalty.status === "checking" || !form.loyalty_phone.trim()}
                  onClick={checkLoyaltyPoints}
                  style={{ flex: "0 0 auto" }}
                >
                  {loyalty.status === "checking" ? "Checking…" : "Check points"}
                </button>
              </div>
              {loyalty.status === "found" && (
                <div style={{ marginTop: 8 }}>
                  <p className="form-note" style={{ margin: "0 0 6px" }}>
                    {loyalty.points} points available (₦{loyalty.nairaPerPoint} off per point).
                  </p>
                  {canRedeem ? (
                    <input
                      type="number"
                      min="0"
                      max={loyalty.points}
                      placeholder="Points to redeem"
                      value={form.redeem_points}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === "") {
                          setForm({ ...form, redeem_points: "" });
                          return;
                        }
                        const clamped = Math.max(0, Math.min(Number(raw) || 0, loyalty.points));
                        setForm({ ...form, redeem_points: String(clamped) });
                      }}
                    />
                  ) : (
                    <p className="form-note" style={{ margin: 0 }}>
                      Redeeming unlocks at {loyalty.minRedeem.toLocaleString()} points — keep earning, you're {(loyalty.minRedeem - loyalty.points).toLocaleString()} away.
                    </p>
                  )}
                </div>
              )}
              {loyalty.status === "not-found" && <p className="form-error">{loyalty.error}</p>}
            </div>
            {error && (
              <p className="form-error">
                {error}
                {error.includes("PAYSTACK") && " (Payments aren't set up on this site yet.)"}
              </p>
            )}
            <button
              type="submit"
              className="button button-primary"
              disabled={status === "submitting" || !form.fulfillment_method || asapBlockedByCutoff || scheduledAfterCutoff || scheduledBeforeStart || cakeNeedsMoreNotice}
              style={{ alignSelf: "flex-end", width: "100%", boxSizing: "border-box" }}
            >
              {status === "submitting" ? "Redirecting to payment…" : `Pay ${fmt(total)} with Paystack`}
            </button>
            <a
              href={whatsappLink(buildWhatsAppOrderMessage())}
              target="_blank"
              rel="noopener noreferrer"
              className="button button-ghost"
              style={{ alignSelf: "flex-end", width: "100%", boxSizing: "border-box", textAlign: "center" }}
            >
              Order via WhatsApp instead
            </a>
          </form>
        </div>

        <div className="form-card" style={{ order: 1 }}>
          <h2>Order Summary</h2>
          {items.map((item) => (
            <div key={item.lineId} style={{ padding: "0.5rem 0", borderBottom: "1px solid rgba(0,0,0,0.08)" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>
                  {item.qty} &times; {item.name}
                </span>
                <span>{fmt(item.price * item.qty)}</span>
              </div>
              {item.inscription && (
                <div style={{ fontSize: 12.5, color: "var(--color-hot-pink-dark)", marginTop: 2 }}>
                  Inscription: &ldquo;{item.inscription}&rdquo;
                </div>
              )}
              {item.designNotes && (
                <div style={{ fontSize: 12.5, color: "var(--color-hot-pink-dark)", marginTop: 2 }}>
                  Color: &ldquo;{item.designNotes}&rdquo;
                </div>
              )}
              {item.addons && (
                <div style={{ fontSize: 12.5, color: "var(--color-hot-pink-dark)", marginTop: 2 }}>
                  Add-ons: &ldquo;{item.addons}&rdquo;
                </div>
              )}
              {item.flavorBreakdown && (
                <div style={{ fontSize: 12.5, color: "var(--color-hot-pink-dark)", marginTop: 2 }}>
                  {formatFlavorBreakdown(item.flavorBreakdown)}
                </div>
              )}
            </div>
          ))}
          <div className="cart-summary">
            <span>Subtotal</span>
            <span>{fmt(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="cart-summary" style={{ color: "var(--color-hot-pink-dark)" }}>
              <span>Loyalty discount ({redeemPoints} pts)</span>
              <span>&minus;{fmt(discount)}</span>
            </div>
          )}
          {deliveryFee > 0 && (
            <div className="cart-summary">
              <span>{deliveryMethod === "car" ? "Car" : "Bike"} delivery ({form.delivery_area})</span>
              <span>{fmt(deliveryFee)}</span>
            </div>
          )}
          <div className="cart-summary">
            <span>Total</span>
            <span>{fmt(total)}</span>
          </div>
          {loyalty.status === "found" && (
            <p className="form-note" style={{ marginTop: 6 }}>
              You'll earn {Math.floor(total / 200)} points on this order.
            </p>
          )}
          {form.fulfillment_method === "delivery" && form.gift_note && (
            <div style={{ fontSize: 12.5, color: "var(--color-hot-pink-dark)", marginTop: 10 }}>
              Note card: &ldquo;{form.gift_note}&rdquo;
            </div>
          )}
          <div style={{ fontSize: 12.5, marginTop: 10 }}>
            {form.timing_choice === "scheduled" && form.requested_date
              ? `Requested for: ${formatRequestedAt(`${form.requested_date}T${form.requested_time || "09:00"}`)}`
              : "As soon as possible"}
          </div>
        </div>
      </div>
    </section>
  );
}
