import { useEffect, useRef, useState } from "react";
import { toBlob } from "html-to-image";
import { usePosAuth } from "../PosAuthContext.jsx";
import { posApi, PAYMENT_METHODS } from "../posApi.js";

function fmt(n) {
  return "₦" + Math.round(n).toLocaleString();
}

function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) =>
      r
        .map((v) => {
          const s = String(v ?? "");
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        })
        .join(","),
    )
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const VAT_RATE = 7.5; // Nigerian VAT, already included in the menu prices.

const PERIODS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "all", label: "All time" },
];

// Earliest sale timestamp to include for a period (local time). "week" starts
// Monday; "all" returns the epoch so nothing is filtered out.
function periodStart(key) {
  const now = new Date();
  if (key === "today") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (key === "yesterday") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - 1);
    return d;
  }
  if (key === "week") {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    const mondayOffset = (d.getDay() + 6) % 7; // Sun=6 … Mon=0
    d.setDate(d.getDate() - mondayOffset);
    return d;
  }
  if (key === "month") {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  return new Date(0);
}

// Exclusive upper bound for a period; null means "up to now". Only "yesterday"
// is a closed window — it ends at the start of today.
function periodEnd(key) {
  if (key === "yesterday") {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }
  return null;
}

export default function Reports() {
  const { currentStaff, isManager } = usePosAuth();
  const [period, setPeriod] = useState("today");
  const [day, setDay] = useState(""); // a specific day (yyyy-mm-dd) when period === "day"
  const [sales, setSales] = useState(null);
  const [waste, setWaste] = useState(null);
  const [customers, setCustomers] = useState(null);
  const [staffList, setStaffList] = useState(null);
  const [pottery, setPottery] = useState(null);
  const [cashMoves, setCashMoves] = useState(null);
  const summaryRef = useRef(null);
  const [savingImg, setSavingImg] = useState(false);

  async function downloadSummary() {
    const node = summaryRef.current;
    if (!node || savingImg) return;
    setSavingImg(true);
    try {
      const opts = { pixelRatio: 2, backgroundColor: "#ffffff", filter: (n) => n?.dataset?.capture !== "skip" };
      await toBlob(node, opts); // prime style inlining
      const blob = await toBlob(node, opts);
      if (!blob) throw new Error("no image produced");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `strobrie-payment-summary-${reportDate.replace(/[^0-9A-Za-z]+/g, "-")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      alert("Couldn't save the image: " + e.message);
    } finally {
      setSavingImg(false);
    }
  }

  async function loadAll() {
    const [s, w, c, st, pt, cm] = await Promise.all([
      posApi.listSales(),
      posApi.listWaste(),
      posApi.listCustomers(),
      posApi.listStaff(),
      posApi.potteryBookings().catch(() => []),
      posApi.cashMovements().catch(() => []),
    ]);
    setSales(s);
    setWaste(w);
    setCustomers(c);
    setStaffList(st);
    setPottery(pt);
    setCashMoves(cm);
  }

  useEffect(() => {
    loadAll();
  }, []);

  if (!sales || !waste || !customers || !staffList || !pottery || !cashMoves) return <p>Loading&hellip;</p>;

  const staffName = (id) => staffList.find((s) => s.id === id)?.name || "—";
  const customerName = (id) => (id ? customers.find((c) => c.id === id)?.name || "—" : "—");

  const usingDay = period === "day" && day;
  const dayDate = usingDay ? new Date(day + "T00:00:00") : null;
  const startDate = usingDay ? dayDate : periodStart(period);
  const endDate = usingDay
    ? new Date(dayDate.getFullYear(), dayDate.getMonth(), dayDate.getDate() + 1)
    : periodEnd(period);
  const periodLabel = usingDay
    ? dayDate.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
    : PERIODS.find((p) => p.key === period)?.label || "";
  const inPeriod = (ts) => {
    const t = new Date(ts);
    return t >= startDate && (endDate === null || t < endDate);
  };

  const validSales = sales.filter((s) => !s.voided);
  const periodSales = validSales.filter((s) => inPeriod(s.timestamp));
  const periodTotal = periodSales.reduce((s, x) => s + x.total, 0);
  // Voided sales in the period — excluded from every total above, so surface
  // them here as a reconcile trail (count + value, split by how they were paid).
  const periodVoids = sales.filter((s) => s.voided && inPeriod(s.timestamp));
  const periodVoidTotal = periodVoids.reduce((s, x) => s + x.total, 0);
  const periodVoidCash = periodVoids
    .filter((s) => s.payment_method === "Cash")
    .reduce((s, x) => s + x.total, 0);
  const allTimeTotal = validSales.reduce((s, x) => s + x.total, 0);
  const periodWaste = waste.filter((w) => inPeriod(w.timestamp)).reduce((s, w) => s + w.cost_impact, 0);
  // Pottery is paid via Paystack (separate from till sales) — surface it so the
  // day's take isn't understated. Scoped by when the booking was paid.
  const periodPottery = pottery.filter((b) => inPeriod(b.created_at));
  const periodPotteryTotal = periodPottery.reduce((s, b) => s + b.amount, 0);

  const catTotals = {};
  periodSales.forEach((s) => {
    s.items.forEach((it) => {
      const key = it.category || "Other";
      catTotals[key] = (catTotals[key] || 0) + it.price * it.qty;
    });
  });
  const maxCat = Math.max(1, ...Object.values(catTotals));
  const catEntries = Object.entries(catTotals).sort((a, b) => b[1] - a[1]);

  // Till take split by how it was paid, for end-of-day cross-checking.
  // Non-voided sales only; keep the known methods in order, append any others.
  const payTotals = {};
  const payCounts = {};
  periodSales.forEach((s) => {
    const key = s.payment_method || "Unknown";
    payTotals[key] = (payTotals[key] || 0) + s.total;
    payCounts[key] = (payCounts[key] || 0) + 1;
  });
  const payOrder = [...PAYMENT_METHODS, ...Object.keys(payTotals).filter((k) => !PAYMENT_METHODS.includes(k))];
  const payEntries = payOrder.filter((k) => payTotals[k]).map((k) => [k, payTotals[k], payCounts[k]]);

  // Cash drawer recap — a DAILY view. The "opening balance" is whatever cash was
  // in the drawer at the start of today (carried over from previous days), then
  // today's cash sales / top-ups are added and today's removals taken out.
  const cashDayStart = new Date();
  cashDayStart.setHours(0, 0, 0, 0);
  const cashOpening = cashMoves.find((m) => m.kind === "opening") || null;
  const cashAnchor = cashOpening ? new Date(cashOpening.created_at) : new Date(0);

  // Running drawer balance as of the start of today (everything since the opening
  // count, up to — but not including — today).
  let cashOpeningAmt = cashOpening ? cashOpening.amount : 0;
  sales.forEach((s) => {
    if (s.voided || s.payment_method !== "Cash") return;
    const t = new Date(s.timestamp);
    if (t > cashAnchor && t < cashDayStart) cashOpeningAmt += s.total;
  });
  cashMoves.forEach((m) => {
    const t = new Date(m.created_at);
    if (t <= cashAnchor || t >= cashDayStart) return;
    if (m.kind === "in") cashOpeningAmt += m.amount;
    else if (m.kind === "out") cashOpeningAmt -= m.amount;
  });

  // Today's activity only.
  const cashSalesSince = sales
    .filter((s) => !s.voided && s.payment_method === "Cash" && new Date(s.timestamp) >= cashDayStart && new Date(s.timestamp) > cashAnchor)
    .reduce((sum, s) => sum + s.total, 0);
  let cashManualIn = 0;
  let cashRemoved = 0;
  cashMoves.forEach((m) => {
    const t = new Date(m.created_at);
    if (t < cashDayStart || t <= cashAnchor) return;
    if (m.kind === "in") cashManualIn += m.amount;
    else if (m.kind === "out") cashRemoved += m.amount;
  });
  const cashAdded = cashSalesSince + cashManualIn;
  const cashBalance = cashOpeningAmt + cashAdded - cashRemoved;

  // Actual calendar date (or range) the summary covers.
  const reportDate = (() => {
    const fmtD = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    if (period === "all") return "All time";
    const end = endDate ? new Date(endDate.getTime() - 1) : new Date();
    if (startDate.toDateString() === end.toDateString()) return fmtD(startDate);
    return `${fmtD(startDate)} – ${fmtD(end)}`;
  })();

  // All sales (incl. voided, shown struck-through) within the period, newest
  // first, capped so a long "All time" list doesn't render thousands of rows.
  const recentSales = sales.filter((s) => inPeriod(s.timestamp)).slice(0, 50);

  async function handleVoid(saleId, total) {
    if (!window.confirm(`Void this sale for ${fmt(total)}? This restores inventory and loyalty points.`)) return;
    await posApi.voidSale(saleId, currentStaff.id);
    await loadAll();
  }

  function printReceipt(sale) {
    const tax = Math.round((sale.total * VAT_RATE) / (100 + VAT_RATE));
    const cust = sale.customer_id ? customerName(sale.customer_id) : null;
    const rows = sale.items
      .map((it) => {
        const [base, ...mods] = String(it.name).split(" · ");
        const modLine = mods.length ? `<tr><td colspan="2" style="padding-left:12px;color:#555;font-size:12px;">${mods.join(", ")}</td></tr>` : "";
        return `<tr><td>${it.qty} × ${base}</td><td style="text-align:right;">${fmt(it.price * it.qty)}</td></tr>${modLine}`;
      })
      .join("");
    const win = window.open("", "receipt", "width=380,height=600");
    if (!win) return;
    win.document.write(`
      <html><head><title>Receipt #${sale.id}</title>
      <style>body{font-family:monospace;padding:16px;} h2{text-align:center;margin:0;} table{width:100%;font-size:13px;} td{padding:3px 0;} .line{border-top:1px dashed #999;margin:8px 0;} .total{font-weight:bold;font-size:15px;} .meta{font-size:12px;} .c{text-align:center;}</style>
      </head><body>
      <h2>Strobrie</h2>
      <div class="meta c">HFIA Garden, Off Tafawa Balewa Way, Garki, Abuja<br/>www.strobrie.com &middot; 0809 070 1995 / 0802 912 5229</div>
      <div class="line"></div>
      <div class="meta">
        Sale #${sale.id}<br/>
        ${new Date(sale.timestamp).toLocaleString()}<br/>
        Served by ${staffName(sale.staff_id)}${sale.offline ? " (synced from offline)" : ""}
        ${sale.voided ? `<br/><strong>*** VOIDED ***</strong>` : ""}
      </div>
      <div class="line"></div>
      <table>${rows}</table>
      <div class="line"></div>
      <table>
        <tr><td>Subtotal</td><td style="text-align:right;">${fmt(sale.subtotal)}</td></tr>
        ${sale.discount > 0 ? `<tr><td>Loyalty discount${sale.points_redeemed ? ` (${sale.points_redeemed} pts)` : ""}</td><td style="text-align:right;">-${fmt(sale.discount)}</td></tr>` : ""}
        <tr class="total"><td>Total</td><td style="text-align:right;">${fmt(sale.total)}</td></tr>
        <tr><td>Tax inc. ${VAT_RATE}%</td><td style="text-align:right;">${fmt(tax)}</td></tr>
        <tr><td>Paid &middot; ${sale.payment_method}</td><td style="text-align:right;">${fmt(sale.total)}</td></tr>
        ${cust ? `<tr><td>${cust}</td><td style="text-align:right;">+${sale.points_earned} pts</td></tr>` : ""}
      </table>
      <div class="line"></div>
      <div class="meta c">${sale.voided ? "This sale was voided." : "Thank you!"}</div>
      <div class="c" style="margin-top:14px;">
        <button onclick="window.print()" style="font-family:inherit;font-size:13px;padding:7px 16px;border:1px solid #999;border-radius:6px;background:#fff;cursor:pointer;">Print</button>
      </div>
      </body></html>
    `);
    win.document.close();
  }

  function exportSalesCSV() {
    const rows = [["Date", "Staff", "Payment", "Customer", "Subtotal", "Discount", "Total", "Points Earned", "Points Redeemed", "Voided"]];
    sales.forEach((s) =>
      rows.push([
        new Date(s.timestamp).toLocaleString(),
        staffName(s.staff_id),
        s.payment_method,
        customerName(s.customer_id),
        s.subtotal,
        s.discount,
        s.total,
        s.points_earned,
        s.points_redeemed,
        s.voided ? "yes" : "no",
      ]),
    );
    downloadCSV("strobrie-sales.csv", rows);
  }

  function exportWasteCSV() {
    const rows = [["Date", "Item", "Qty", "Unit", "Unit Cost", "Cost Impact", "Reason", "Staff", "Notes"]];
    waste.forEach((w) =>
      rows.push([
        new Date(w.timestamp).toLocaleString(),
        w.item_name,
        w.qty,
        w.unit,
        w.unit_cost,
        w.cost_impact,
        w.reason,
        staffName(w.staff_id),
        w.notes,
      ]),
    );
    downloadCSV("strobrie-waste.csv", rows);
  }

  return (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
        {PERIODS.map((p) => (
          <button
            key={p.key}
            className="link-btn"
            onClick={() => setPeriod(p.key)}
            style={{
              padding: "5px 14px",
              borderRadius: 999,
              textDecoration: "none",
              border: `1px solid ${period === p.key ? "var(--rust)" : "rgba(0,0,0,0.15)"}`,
              background: period === p.key ? "var(--rust)" : "transparent",
              color: period === p.key ? "#fff" : "var(--ink)",
              fontWeight: period === p.key ? 700 : 500,
            }}
          >
            {p.label}
          </button>
        ))}
        <input
          type="date"
          value={day}
          max={new Date().toLocaleDateString("en-CA")}
          onChange={(e) => { setDay(e.target.value); setPeriod(e.target.value ? "day" : "today"); }}
          title="Pick a specific day"
          style={{
            padding: "5px 12px",
            borderRadius: 999,
            border: `1px solid ${usingDay ? "var(--rust)" : "rgba(0,0,0,0.15)"}`,
            background: usingDay ? "var(--rust)" : "transparent",
            color: usingDay ? "#fff" : "var(--ink)",
            fontWeight: usingDay ? 700 : 500,
            fontFamily: "inherit",
            fontSize: "inherit",
          }}
        />
      </div>

      <div className="panel" ref={summaryRef}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
          <div>
            <h3 style={{ marginBottom: 2 }}>Payment Summary — {periodLabel}</h3>
            <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 10 }}>{reportDate}</div>
          </div>
          <button data-capture="skip" className="log-btn" style={{ whiteSpace: "nowrap", width: "auto" }} onClick={downloadSummary} disabled={savingImg}>
            {savingImg ? "Saving…" : "Download Summary"}
          </button>
        </div>
        {payEntries.length === 0 ? (
          <div className="empty-note">No sales in this period.</div>
        ) : (
          <table className="log-table">
            <thead>
              <tr>
                <th>Method</th>
                <th style={{ textAlign: "right" }}>Transactions</th>
                <th style={{ textAlign: "right" }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {payEntries.map(([method, amt, count]) => (
                <tr key={method}>
                  <td>{method}</td>
                  <td style={{ textAlign: "right" }}>{count}</td>
                  <td style={{ textAlign: "right" }}>{fmt(amt)}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700, borderTop: "2px solid var(--line)" }}>
                <td>Total</td>
                <td style={{ textAlign: "right" }}>{periodSales.length}</td>
                <td style={{ textAlign: "right" }}>{fmt(periodTotal)}</td>
              </tr>
            </tbody>
          </table>
        )}
        {periodVoidTotal > 0 && (
          <div style={{ marginTop: 8, fontSize: 12.5, color: "var(--ink-soft)" }}>
            Voided in this period: <strong>{periodVoids.length}</strong> {periodVoids.length === 1 ? "sale" : "sales"} · <strong>{fmt(periodVoidTotal)}</strong>
            {periodVoidCash > 0 && <> (incl. <strong>{fmt(periodVoidCash)}</strong> cash)</>} — excluded from the totals above.
          </div>
        )}
        {period === "today" && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--line)" }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Cash Drawer</div>
            <div style={{ fontSize: 13, color: "var(--ink)", display: "flex", gap: 14, flexWrap: "wrap" }}>
              <span>Opening balance: <strong>{fmt(cashOpeningAmt)}</strong></span>
              <span>Added (cash sales{cashManualIn > 0 ? " + top-ups" : ""}): <strong style={{ color: "#1e7d34" }}>+{fmt(cashAdded)}</strong></span>
              {cashRemoved > 0 && <span>Removed: <strong style={{ color: "#9c2626" }}>−{fmt(cashRemoved)}</strong></span>}
              <span>Current balance: <strong>{fmt(cashBalance)}</strong></span>
            </div>
          </div>
        )}
      </div>

      <div className="metric-grid">
        <div className="metric-card">
          <div className="label">{periodLabel} sales</div>
          <div className="value">{fmt(periodTotal)}</div>
        </div>
        <div className="metric-card">
          <div className="label">{periodLabel} transactions</div>
          <div className="value">{periodSales.length}</div>
        </div>
        {period !== "all" && (
          <div className="metric-card">
            <div className="label">All-time sales</div>
            <div className="value">{fmt(allTimeTotal)}</div>
          </div>
        )}
        <div className="metric-card">
          <div className="label">{periodLabel} pottery</div>
          <div className="value">{fmt(periodPotteryTotal)}</div>
          {periodPottery.length > 0 && (
            <div style={{ fontSize: 11.5, color: "var(--ink-soft)", marginTop: 2 }}>
              {periodPottery.length} booking{periodPottery.length === 1 ? "" : "s"}
            </div>
          )}
        </div>
        <div className="metric-card">
          <div className="label">{periodLabel} waste cost</div>
          <div className="value">{fmt(periodWaste)}</div>
        </div>
        <div className="metric-card">
          <div className="label">Loyalty customers (total)</div>
          <div className="value">{customers.length}</div>
        </div>
      </div>

      <div className="panel">
        <h3>Sales by category — {periodLabel}</h3>
        {catEntries.length === 0 ? (
          <div className="empty-note">No sales in this period.</div>
        ) : (
          catEntries.map(([cat, amt]) => (
            <div className="bar-row" key={cat}>
              <div className="label">{cat}</div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${((amt / maxCat) * 100).toFixed(0)}%` }} />
              </div>
              <div className="amt">{fmt(amt)}</div>
            </div>
          ))
        )}
      </div>

      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Sales — {periodLabel}</h3>
          <div>
            <button className="link-btn" onClick={exportSalesCSV}>
              Export sales CSV
            </button>
            <button className="link-btn" style={{ marginLeft: 12 }} onClick={exportWasteCSV}>
              Export waste CSV
            </button>
          </div>
        </div>
        {recentSales.length === 0 ? (
          <div className="empty-note">No sales in this period.</div>
        ) : (
          <table className="log-table">
            <thead>
              <tr>
                <th>Total</th>
                <th>Payment</th>
                <th>Customer</th>
                <th>Staff</th>
                <th>When</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {recentSales.map((s) => (
                <tr key={s.id} style={s.voided ? { opacity: 0.55, textDecoration: "line-through" } : undefined}>
                  <td>{fmt(s.total)}</td>
                  <td>{s.payment_method}</td>
                  <td>{customerName(s.customer_id)}</td>
                  <td>{staffName(s.staff_id)}</td>
                  <td>{new Date(s.timestamp).toLocaleString()}</td>
                  <td style={{ textDecoration: "none", whiteSpace: "nowrap" }}>
                    <button className="link-btn" onClick={() => printReceipt(s)}>
                      Receipt
                    </button>
                    {s.voided ? (
                      <span className="reason-tag" style={{ marginLeft: 8 }}>
                        Voided
                      </span>
                    ) : (
                      isManager && (
                        <button className="link-btn" style={{ marginLeft: 8, color: "var(--rust-dark)" }} onClick={() => handleVoid(s.id, s.total)}>
                          Void
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
