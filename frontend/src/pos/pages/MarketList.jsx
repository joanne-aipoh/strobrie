import { Fragment, useEffect, useMemo, useState } from "react";
import { posApi } from "../posApi.js";
import { usePosAuth } from "../PosAuthContext.jsx";

// The two weekly market days…
const DAYS = [
  { key: "tuesday", label: "Tuesday" },
  { key: "thursday", label: "Thursday" },
];
// …plus standing vendors you place orders with. Each gets its own tab.
const VENDORS = [
  { key: "farmfrost", label: "Farmfrost" },
  { key: "rosla", label: "Rosla" },
  { key: "ejor", label: "Ejor Bakers" },
];
const LISTS = [...DAYS, ...VENDORS];
const isVendorKey = (k) => VENDORS.some((v) => v.key === k);
const listLabel = (k) => (LISTS.find((l) => l.key === k) || {}).label || k;

const label = { fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 3, display: "block" };
const field = { width: "100%", padding: "8px 10px", fontSize: 14, border: "1px solid var(--line)", borderRadius: 8, background: "#fff", boxSizing: "border-box" };
const cellInput = { padding: "5px 8px", fontSize: 13.5, border: "1px solid var(--line)", borderRadius: 7, background: "#fff", boxSizing: "border-box" };

function money(n) {
  return "₦" + Math.round(n || 0).toLocaleString("en-NG");
}
function fmtQty(q) {
  const n = Number(q || 0);
  return Number.isInteger(n) ? String(n) : String(n);
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function MarketList() {
  const { currentStaff } = usePosAuth();
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [day, setDay] = useState("tuesday"); // which market list to view/print
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [listDelId, setListDelId] = useState(null); // delete-confirm for a day/vendor list row
  const [query, setQuery] = useState(""); // catalog search
  const [sending, setSending] = useState(false);
  const [sentMsg, setSentMsg] = useState("");
  const [expanded, setExpanded] = useState(() => new Set()); // which catalog categories are open
  const [reqs, setReqs] = useState([]); // requisitions, to link each list to its own

  const toggleCat = (cat) => setExpanded((prev) => {
    const n = new Set(prev);
    n.has(cat) ? n.delete(cat) : n.add(cat);
    return n;
  });

  function load() {
    return posApi.marketItems().then(setItems).catch((e) => setError(e.message));
  }
  function loadReqs() {
    return posApi.requisitions().then(setReqs).catch(() => {});
  }
  useEffect(() => { load(); loadReqs(); }, []);

  // Optimistic patch — update the row locally, then persist; reload on failure.
  async function patch(id, data) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...data } : it)));
    try {
      await posApi.updateMarketItem(id, data);
    } catch (e) {
      setError(e.message);
      load();
    }
  }

  async function addItem(e) {
    e.preventDefault();
    if (!name.trim()) { setError("Enter an item name."); return; }
    setBusy(true);
    setError("");
    try {
      await posApi.addMarketItem({
        name: name.trim(),
        category: category.trim(),
        price: Number(price || 0),
      });
      setName("");
      setPrice("");
      // keep category so a run of same-category items is quick to enter
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    try {
      await posApi.deleteMarketItem(id);
      setConfirmingId(null);
      await load();
    } catch (e) {
      setError(e.message);
    }
  }

  const grouped = useMemo(() => {
    if (!items) return [];
    const q = query.trim().toLowerCase();
    const list = q
      ? items.filter((it) => (`${it.name} ${it.category}`).toLowerCase().includes(q))
      : items;
    const by = {};
    list.forEach((it) => {
      const c = it.category || "Other";
      (by[c] = by[c] || []).push(it);
    });
    return Object.entries(by).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items, query]);
  const matchCount = useMemo(() => grouped.reduce((s, [, l]) => s + l.length, 0), [grouped]);
  const categories = useMemo(
    () => [...new Set((items || []).map((it) => it.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [items],
  );

  const neededFor = (d) => (items || []).filter((it) => it.status === "needed" && it.market_day === d);
  const dayList = neededFor(day);
  const toBuy = dayList.filter((it) => !it.paid);        // fresh — counts toward budget & requisition
  const alreadyPaid = dayList.filter((it) => it.paid);    // carried from a paid run — don't re-charge
  const dayTotal = toBuy.reduce((s, it) => s + it.price * it.qty, 0);
  const isVendor = isVendorKey(day);                      // vendor order vs weekly market day
  const curLabel = listLabel(day);
  const kindWord = isVendor ? "order" : "list";           // "Farmfrost order" vs "Tuesday list"
  const otherDay = day === "tuesday" ? "thursday" : "tuesday"; // carry target (market days only)
  const otherLabel = listLabel(otherDay);

  // Confirm a purchase: item leaves the list, back to In stock.
  const markBought = (it) => patch(it.id, { status: "in_stock", paid: false });
  // Not found at market: move to the other day, flagged already-paid so its
  // money is NOT charged again on the next requisition (market days only).
  const carryOver = (it) => patch(it.id, { market_day: otherDay, paid: true });

  // The open (not-yet-paid) requisition this list was last sent as, if any.
  const STATUS_LABEL = { not_paid: "Not paid", pending: "Pending", debit_pending: "Debit pending", paid: "Paid" };
  const linkedReq = useMemo(() => {
    const open = reqs.filter((r) => r.source_list === day && r.status !== "paid");
    open.sort((a, b) => b.id - a.id);
    return open[0] || null;
  }, [reqs, day]);

  // Send the day's fresh (unpaid) items to Requisitions — creating a new request,
  // or UPDATING the one already linked to this list so edits don't duplicate it.
  async function sendToRequisition() {
    if (toBuy.length === 0) {
      setError(alreadyPaid.length ? `Everything on ${curLabel} was already paid for — nothing new to approve.` : "");
      return;
    }
    const updating = !!linkedReq;
    const description = `${curLabel} ${isVendor ? "order" : "shopping list"} — ${toBuy.length} item${toBuy.length === 1 ? "" : "s"}`;
    const notes = toBuy.map((it) => `${it.name} ×${fmtQty(it.qty)}`).join(", ");
    if (!window.confirm(
      updating
        ? `Update the ${curLabel} requisition (ERF #${linkedReq.id}) to ${toBuy.length} item${toBuy.length === 1 ? "" : "s"}, ${money(dayTotal)}?`
        : `Send the ${curLabel} ${kindWord} — ${toBuy.length} item${toBuy.length === 1 ? "" : "s"}, ${money(dayTotal)} — to Requisitions for approval?`,
    )) return;
    setSending(true);
    setError("");
    setSentMsg("");
    try {
      if (updating) {
        await posApi.updateRequisition(linkedReq.id, {
          date: linkedReq.date,
          description,
          total_price: Math.round(dayTotal),
          notes,
        });
        setSentMsg(`Updated the ${curLabel} requisition (ERF #${linkedReq.id}).`);
      } else {
        await posApi.addRequisition({
          date: todayIso(),
          requested_by: currentStaff?.name || "Market run",
          vendor_name: isVendor ? curLabel : "Market",
          source_list: day,
          description,
          total_price: Math.round(dayTotal),
          notes,
          raised_by_staff_id: currentStaff?.id ?? null,
        });
        setSentMsg(`Sent the ${curLabel} ${kindWord} to Requisitions for approval.`);
      }
      await loadReqs();
    } catch (e) {
      setError(e.message);
    } finally {
      setSending(false);
    }
  }

  function downloadList() {
    const dayLabel = curLabel;
    const sheetKind = isVendor ? "order" : "shopping list";
    const dateStr = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

    // Layout (CSS pixels, drawn at 2x for crisp text).
    // Longer lists split into two balanced columns so the sheet is wide, not tall.
    const PAD = 40;
    const ROW_H = 44;
    const nCols = dayList.length > 5 ? 2 : 1;
    const colGap = 60;
    const colW = nCols === 2 ? 540 : 688;
    const W = PAD * 2 + colW * nCols + colGap * (nCols - 1);

    // Split the items into balanced columns (left fills first).
    const per = Math.ceil(dayList.length / nCols);
    const columns = [];
    for (let c = 0; c < nCols; c++) columns.push(dayList.slice(c * per, c * per + per));
    const maxRows = Math.max(1, ...columns.map((c) => c.length));

    const headTop = PAD + 74; // table header baseline band
    const rowsTop = headTop + ROW_H;
    const footTop = rowsTop + maxRows * ROW_H;
    const H = footTop + ROW_H + 84;

    const scale = 2;
    const canvas = document.createElement("canvas");
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext("2d");
    ctx.scale(scale, scale);

    const ink = "#2b1d22";
    const rust = "#8f3e1f";
    const muted = "#6b6b6b";
    const line = "#ddd";
    const serif = "Georgia, 'Times New Roman', serif";
    const rowFont = `600 18px ${serif}`;

    // Background
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);

    // Title
    ctx.fillStyle = ink;
    ctx.textBaseline = "alphabetic";
    ctx.font = `bold 28px ${serif}`;
    ctx.textAlign = "left";
    ctx.fillText(`Strobrie — ${dayLabel} ${sheetKind}`, PAD, PAD + 24);

    // Subtitle
    ctx.fillStyle = muted;
    ctx.font = `17px ${serif}`;
    ctx.fillText(`${dateStr} · ${dayList.length} item${dayList.length === 1 ? "" : "s"}`, PAD, PAD + 52);

    // Draw one column of the table at horizontal offset baseX.
    function drawColumn(colItems, baseX) {
      const xItem = baseX;
      const xTotal = baseX + colW;
      const xUnit = baseX + colW - 120;
      const xQty = baseX + colW - 250;

      // Header
      ctx.fillStyle = ink;
      ctx.font = `bold 18px ${serif}`;
      ctx.textAlign = "left";
      ctx.fillText("Item", xItem, headTop + 22);
      ctx.textAlign = "right";
      ctx.fillText("Qty", xQty, headTop + 22);
      ctx.fillText("Unit price", xUnit, headTop + 22);
      ctx.fillText("Total", xTotal, headTop + 22);
      ctx.strokeStyle = "#333";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xItem, headTop + ROW_H - 6);
      ctx.lineTo(xTotal, headTop + ROW_H - 6);
      ctx.stroke();

      // Rows
      colItems.forEach((it, i) => {
        const y = rowsTop + i * ROW_H + 26;
        ctx.font = rowFont;
        ctx.fillStyle = ink;
        ctx.textAlign = "left";
        let nameText = it.name;
        const maxNameW = xQty - 80 - xItem; // clip names so they don't hit the Qty column
        while (ctx.measureText(nameText).width > maxNameW && nameText.length > 4) {
          nameText = nameText.slice(0, -2);
        }
        if (nameText !== it.name) nameText = nameText.replace(/…?$/, "…");
        ctx.fillText(nameText, xItem, y);
        if (it.paid) {
          const nw = ctx.measureText(nameText).width;
          ctx.fillStyle = rust;
          ctx.font = `13px ${serif}`;
          ctx.fillText("(paid)", xItem + nw + 8, y);
          ctx.font = rowFont;
        }
        ctx.fillStyle = ink;
        ctx.textAlign = "right";
        ctx.fillText(fmtQty(it.qty), xQty, y);
        ctx.fillText(money(it.price), xUnit, y);
        ctx.fillText(it.paid ? "paid" : money(it.price * it.qty), xTotal, y);
        // row separator
        ctx.strokeStyle = line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(xItem, rowsTop + i * ROW_H + ROW_H - 8);
        ctx.lineTo(xTotal, rowsTop + i * ROW_H + ROW_H - 8);
        ctx.stroke();
      });
    }

    columns.forEach((colItems, c) => {
      const baseX = PAD + c * (colW + colGap);
      drawColumn(colItems, baseX);
    });

    // Footer total (spans the full width, right-aligned)
    const fy = footTop + 28;
    ctx.strokeStyle = "#333";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAD, footTop);
    ctx.lineTo(W - PAD, footTop);
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = `bold 19px ${serif}`;
    ctx.textAlign = "right";
    ctx.fillText("Budget total", W - PAD - 170, fy);
    ctx.fillText(money(dayTotal), W - PAD, fy);

    // Signature line
    ctx.fillStyle = muted;
    ctx.font = `16px ${serif}`;
    ctx.textAlign = "left";
    ctx.fillText("Prepared by ________________     Approved by ________________", PAD, H - 32);

    canvas.toBlob((blob) => {
      if (!blob) { setError("Could not create the image. Try again."); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safe = `${dayLabel}-${sheetKind}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      a.href = url;
      a.download = `strobrie-${safe}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }

  if (items === null) return <p>Loading&hellip;</p>;

  const totalNeeded = (items || []).filter((it) => it.status === "needed").length;

  return (
    <>
      {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}

      {/* The actionable output: the day's shopping list, printable. */}
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Shopping list</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="log-btn" style={{ whiteSpace: "nowrap", width: "auto", marginTop: 0, background: "#fff", color: "var(--rust)", border: "1px solid var(--rust)" }} onClick={downloadList} disabled={dayList.length === 0}>
              Download List
            </button>
            <button className="log-btn" style={{ whiteSpace: "nowrap", width: "auto", marginTop: 0 }} onClick={sendToRequisition} disabled={toBuy.length === 0 || sending}>
              {sending ? "Saving…" : linkedReq ? "Update requisition →" : "Send for approval →"}
            </button>
          </div>
        </div>

        {linkedReq && (
          <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--ink-soft)" }}>
            Linked to requisition <strong style={{ color: "var(--ink)" }}>ERF #{linkedReq.id}</strong>
            <span className="reason-tag" style={{ marginLeft: 6 }}>{STATUS_LABEL[linkedReq.status] || linkedReq.status}</span>
            {" "}· edit the list and press <em>Update requisition</em> to re-sync it.
          </div>
        )}

        {sentMsg && (
          <div style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, background: "#eaf1e5", color: "#3b5b31", fontSize: 13, fontWeight: 600 }}>
            ✓ {sentMsg} <span style={{ fontWeight: 400 }}>Check the Requisitions tab.</span>
          </div>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 10, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
          {LISTS.map((d, i) => {
            const n = neededFor(d.key).length;
            const on = day === d.key;
            const firstVendor = i === DAYS.length;
            return (
              <Fragment key={d.key}>
                {firstVendor && <span style={{ width: 1, alignSelf: "stretch", background: "var(--line)", margin: "2px 2px" }} aria-hidden />}
                <button
                  onClick={() => setDay(d.key)}
                  style={{
                    padding: "6px 14px", fontSize: 13.5, borderRadius: 999, cursor: "pointer", fontWeight: on ? 700 : 500,
                    border: "1px solid " + (on ? "var(--rust)" : "var(--line)"),
                    background: on ? "var(--rust)" : "#fff", color: on ? "#fff" : "var(--ink)",
                  }}
                >
                  {d.label}{n > 0 ? ` · ${n}` : ""}
                </button>
              </Fragment>
            );
          })}
        </div>

        {dayList.length === 0 ? (
          <div className="empty-note">Nothing marked “Needed” for {curLabel} yet.</div>
        ) : (
          <>
            <div style={{ fontSize: 12.5, color: "var(--ink-soft)", marginBottom: 8 }}>
              {toBuy.length} to buy · <strong style={{ color: "var(--ink)" }}>{money(dayTotal)}</strong>
              {alreadyPaid.length > 0 && <> · {alreadyPaid.length} carried over (already paid, not re-charged)</>}
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="log-table">
                <thead>
                  <tr><th>Item</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Total</th><th></th></tr>
                </thead>
                <tbody>
                  {dayList.map((it) => (
                    <tr key={it.id} style={it.paid ? { background: "#faf4ee" } : undefined}>
                      <td>
                        {it.name}
                        {it.paid && <span className="reason-tag" style={{ marginLeft: 6, background: "#f3e4d6", color: "#8f3e1f" }}>paid</span>}
                      </td>
                      <td style={{ textAlign: "right" }}>{fmtQty(it.qty)}</td>
                      <td style={{ textAlign: "right" }}>{money(it.price)}</td>
                      <td style={{ textAlign: "right", fontWeight: 600, color: it.paid ? "var(--ink-soft)" : "var(--ink)" }}>
                        {it.paid ? "—" : money(it.price * it.qty)}
                      </td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {listDelId === it.id ? (
                          <>
                            <span style={{ fontSize: 12, color: "var(--ink-soft)", marginRight: 6 }}>Delete?</span>
                            <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => { setListDelId(null); remove(it.id); }}>Yes</button>
                            <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => setListDelId(null)}>No</button>
                          </>
                        ) : (
                          <>
                            <button className="link-btn" style={{ color: "#3b5b31", fontWeight: 700 }} onClick={() => markBought(it)} title={isVendor ? "Confirm received — removes it from the list" : "Confirm bought — removes it from the list"}>
                              ✓ {isVendor ? "Received" : "Bought"}
                            </button>
                            {!isVendor && (
                              <button className="link-btn" style={{ marginLeft: 10, color: "var(--rust)" }} onClick={() => carryOver(it)} title={it.paid ? `Still not found — carry to ${otherLabel} (stays already-paid)` : `Not found — carry to ${otherLabel} (already paid)`}>
                                ↪ {otherLabel.slice(0, 3)}
                              </button>
                            )}
                            <button className="link-btn" style={{ marginLeft: 10, color: "var(--ink-soft)" }} onClick={() => setListDelId(it.id)} title="Delete this item from the catalog permanently">
                              ✕
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700, borderTop: "2px solid var(--line)" }}>
                    <td colSpan={3} style={{ textAlign: "right" }}>Budget total</td>
                    <td style={{ textAlign: "right" }}>{money(dayTotal)}</td>
                    <td></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* The master catalog: everything the café buys. */}
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>
            All items
            {totalNeeded > 0 && <span className="reason-tag" style={{ marginLeft: 8 }}>{totalNeeded} needed</span>}
          </h3>
          <button className="log-btn" style={{ whiteSpace: "nowrap", width: "auto", marginTop: 0 }} onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? "Close" : "+ Add item"}
          </button>
        </div>

        {items.length > 0 && (
          <div style={{ position: "relative", marginTop: 12 }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items…"
              style={{ ...field, paddingRight: query ? 64 : 10 }}
            />
            {query && (
              <button
                className="link-btn"
                onClick={() => setQuery("")}
                style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", color: "var(--ink-soft)", fontSize: 12.5 }}
              >
                Clear
              </button>
            )}
          </div>
        )}

        {showAdd && (
          <form onSubmit={addItem} style={{ background: "var(--cream-2)", borderRadius: 8, padding: 12, marginTop: 12 }}>
            <div className="form-grid">
              <div className="form-field"><label style={label}>Item name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} style={field} placeholder="e.g. Full cream milk" autoFocus />
              </div>
              <div className="form-field"><label style={label}>Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} style={field}>
                  <option value="">Select category…</option>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="form-field"><label style={label}>Usual price (₦)</label>
                <input type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} style={field} placeholder="0" />
              </div>
            </div>
            <div style={{ marginTop: 10 }}>
              <button type="submit" className="log-btn" style={{ marginTop: 0 }} disabled={busy}>{busy ? "Adding…" : "Add to list"}</button>
            </div>
          </form>
        )}

        {items.length === 0 ? (
          <div className="empty-note" style={{ marginTop: 12 }}>No items yet. Add what you buy at market, or send Claude your list to pre-load it.</div>
        ) : matchCount === 0 ? (
          <div className="empty-note" style={{ marginTop: 12 }}>No items match “{query}”.</div>
        ) : (
          grouped.map(([cat, list]) => {
            const open = query.trim() ? true : expanded.has(cat);
            const neededHere = list.filter((it) => it.status === "needed").length;
            return (
            <div key={cat} style={{ marginTop: 14 }}>
              <button
                onClick={() => toggleCat(cat)}
                disabled={!!query.trim()}
                style={{
                  display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left",
                  background: "none", border: "none", padding: "4px 0", cursor: query.trim() ? "default" : "pointer",
                  fontSize: 12, fontWeight: 700, color: "var(--ink-soft)", textTransform: "uppercase", letterSpacing: 0.5,
                  borderBottom: "1px solid var(--line)", marginBottom: open ? 6 : 0,
                }}
              >
                <span style={{ fontSize: 10, color: "var(--rust)", width: 10 }}>{open ? "▾" : "▸"}</span>
                <span style={{ flex: 1 }}>{cat}</span>
                {neededHere > 0 && <span className="reason-tag" style={{ textTransform: "none", letterSpacing: 0 }}>{neededHere} needed</span>}
                <span style={{ color: "var(--line-strong, #b9a89a)", fontWeight: 600 }}>{list.length}</span>
              </button>
              {open && list.map((it) => {
                const needed = it.status === "needed";
                return (
                  <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "7px 0", borderBottom: "1px solid var(--line)" }}>
                    {/* In stock / Needed toggle */}
                    <button
                      onClick={() => patch(it.id, { status: needed ? "in_stock" : "needed" })}
                      style={{
                        padding: "4px 10px", fontSize: 12.5, borderRadius: 999, cursor: "pointer", whiteSpace: "nowrap", fontWeight: 600,
                        border: "1px solid " + (needed ? "#b5542d" : "#3b5b31"),
                        background: needed ? "#f3e4d6" : "#eaf1e5",
                        color: needed ? "#8f3e1f" : "#3b5b31",
                      }}
                      title="Tap to toggle"
                    >
                      {needed ? "● Needed" : "✓ In stock"}
                    </button>

                    <input
                      defaultValue={it.name}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.name) patch(it.id, { name: v }); }}
                      style={{ ...cellInput, flex: "2 1 140px", minWidth: 120 }}
                    />
                    <input
                      type="number" min="0"
                      defaultValue={it.price}
                      onBlur={(e) => { const v = Number(e.target.value || 0); if (v !== it.price) patch(it.id, { price: v }); }}
                      style={{ ...cellInput, width: 90, textAlign: "right" }}
                      title="Usual price"
                    />

                    {/* When needed: which list (market day or vendor) + how many */}
                    {needed && (
                      <>
                        <select
                          value={it.market_day}
                          onChange={(e) => patch(it.id, { market_day: e.target.value })}
                          style={{ ...cellInput, width: "auto", cursor: "pointer" }}
                          title="Which list this goes on"
                        >
                          {DAYS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
                          {VENDORS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                        </select>
                        <input
                          type="number" min="0" step="0.5"
                          defaultValue={it.qty}
                          onBlur={(e) => { const v = Number(e.target.value || 0); if (v !== it.qty) patch(it.id, { qty: v }); }}
                          style={{ ...cellInput, width: 62, textAlign: "right" }}
                          title="Qty to buy"
                        />
                      </>
                    )}

                    {confirmingId === it.id ? (
                      <>
                        <button className="link-btn" style={{ color: "var(--danger)", fontWeight: 700 }} onClick={() => remove(it.id)}>Delete</button>
                        <button className="link-btn" onClick={() => setConfirmingId(null)}>Cancel</button>
                      </>
                    ) : (
                      <button className="link-btn" style={{ color: "var(--ink-soft)", marginLeft: "auto" }} onClick={() => setConfirmingId(it.id)}>✕</button>
                    )}
                  </div>
                );
              })}
            </div>
            );
          })
        )}
      </div>
    </>
  );
}
