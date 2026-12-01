import json
import os
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from urllib.parse import quote

from . import pos_models, shop_models

# Same business number as the frontend's WhatsApp button/checkout link
# (frontend/src/whatsapp.js) — kept in sync manually since this is Python,
# not shared JS.
WHATSAPP_NUMBER = "2348090701995"


def _whatsapp_link(message: str) -> str:
    return f"https://wa.me/{WHATSAPP_NUMBER}?text={quote(message)}"

# Sends via Gmail SMTP using the shop's own Gmail account — no separate
# transactional-email service needed. Add SMTP_USER (the Gmail address) and
# SMTP_PASSWORD (a Gmail App Password, not the normal login password — see
# https://myaccount.google.com/apppasswords, requires 2FA enabled) to
# backend/.env. If either is missing, sending is silently skipped so a
# misconfigured mailbox never breaks checkout.
SMTP_HOST = os.getenv("SMTP_HOST", "smtp.gmail.com")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER")
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD")
SMTP_FROM_NAME = os.getenv("SMTP_FROM_NAME", "Strobriē By Joanne")


def _fmt_naira(n: int) -> str:
    return f"₦{n:,.0f}" if isinstance(n, (int, float)) else f"₦{n}"


def _format_flavor_breakdown(raw: str | None) -> str | None:
    if not raw:
        return None
    try:
        breakdown = json.loads(raw)
    except (TypeError, ValueError):
        return None
    return ", ".join(f"{qty} {label}" for label, qty in breakdown.items())


def _item_rows_html(items: list[shop_models.OrderItem]) -> str:
    rows = []
    for item in items:
        details = []
        if item.inscription:
            details.append(f'Inscription: "{item.inscription}"')
        if item.design_notes:
            details.append(f'Color: "{item.design_notes}"')
        if item.addons:
            details.append(f'Add-ons: "{item.addons}"')
        breakdown = _format_flavor_breakdown(item.flavor_breakdown)
        if breakdown:
            details.append(breakdown)
        detail_html = (
            f'<div style="font-size:12.5px;color:#c2477a;margin-top:2px;">{"<br>".join(details)}</div>'
            if details
            else ""
        )
        rows.append(
            f"""
            <tr>
              <td style="padding:8px 0;border-bottom:1px solid rgba(0,0,0,0.08);">
                {item.qty} &times; {item.name}
                {detail_html}
              </td>
              <td style="padding:8px 0;border-bottom:1px solid rgba(0,0,0,0.08);text-align:right;white-space:nowrap;">
                {_fmt_naira(item.price * item.qty)}
              </td>
            </tr>
            """
        )
    return "".join(rows)


def _build_order_email_html(order: shop_models.Order) -> str:
    fulfillment_line = (
        f"Delivery to: {order.delivery_address}" + (f" ({order.delivery_area})" if order.delivery_area else "")
        if order.fulfillment_method == "delivery"
        else "Pickup at the cafe"
    )
    timing_line = (
        f"Requested for: {order.requested_at.strftime('%a, %d %b %Y — %I:%M %p')}"
        if order.requested_at
        else "As soon as possible"
    )
    return f"""
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;color:#1a1a1a;">
      <h1 style="font-size:1.4rem;color:#1a1a1a;margin-bottom:4px;">Thank you, {order.customer_name}!</h1>
      <p style="color:#2f7d4f;font-weight:600;margin-top:0;">
        Payment confirmed — order #{order.id} is on its way to being prepared.
      </p>
      <div style="background:#fdf2ed;border-radius:16px;padding:20px;margin-top:16px;">
        <h2 style="font-size:1.1rem;color:#c2477a;margin-top:0;">Order #{order.id}</h2>
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          {_item_rows_html(order.items)}
        </table>
        <table style="width:100%;margin-top:8px;font-size:14px;">
          <tr><td style="padding-top:4px;">Subtotal</td><td style="padding-top:4px;text-align:right;">{_fmt_naira(order.subtotal)}</td></tr>
          {f'<tr><td style="padding-top:4px;">{order.delivery_method.capitalize()} delivery ({order.delivery_area})</td><td style="padding-top:4px;text-align:right;">{_fmt_naira(order.delivery_fee)}</td></tr>' if order.delivery_fee else ""}
        </table>
        <table style="width:100%;margin-top:4px;font-size:14px;font-weight:700;">
          <tr><td style="padding-top:8px;border-top:1px solid rgba(0,0,0,0.1);">Total</td><td style="padding-top:8px;border-top:1px solid rgba(0,0,0,0.1);text-align:right;">{_fmt_naira(order.total)}</td></tr>
        </table>
        <p style="margin:14px 0 0;font-size:14px;">{fulfillment_line}</p>
        <p style="margin:2px 0 0;font-size:14px;">{timing_line}</p>
      </div>
      <p style="margin-top:20px;font-size:13px;color:#6b6b6b;">
        Questions about your order?
        <a href="{_whatsapp_link(f'Hi Strobriē! I have a question about my order #{order.id}.')}" style="color:#c2477a;font-weight:600;text-decoration:none;">
          Message us on WhatsApp
        </a>.
      </p>
      <p style="margin-top:24px;font-size:13px;color:#6b6b6b;">— Strobriē By Joanne</p>
    </div>
    """


def send_order_confirmation_email(order: shop_models.Order) -> bool:
    """Best-effort — returns False (and prints a warning) instead of raising,
    so a missing/broken mailbox never breaks the checkout flow itself."""
    if not SMTP_USER or not SMTP_PASSWORD:
        print("WARNING: SMTP_USER/SMTP_PASSWORD not set — skipping order confirmation email.")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"Your Strobriē order #{order.id} is confirmed"
    msg["From"] = f"{SMTP_FROM_NAME} <{SMTP_USER}>"
    msg["To"] = order.customer_email
    msg.attach(MIMEText(_build_order_email_html(order), "html"))

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls()
            server.login(SMTP_USER, SMTP_PASSWORD)
            server.sendmail(SMTP_USER, [order.customer_email], msg.as_string())
        return True
    except Exception as e:  # noqa: BLE001 — best-effort send, never break checkout over this
        print(f"WARNING: failed to send order confirmation email for order #{order.id}: {e}")
        return False


def _send(to_email: str, subject: str, html: str, error_context: str) -> bool:
    """Shared best-effort sender — returns False (and prints a warning)
    instead of raising, so a missing/broken mailbox never breaks checkout."""
    if not SMTP_USER or not SMTP_PASSWORD:
        print(f"WARNING: SMTP_USER/SMTP_PASSWORD not set — skipping {error_context}.")
        return False

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{SMTP_FROM_NAME} <{SMTP_USER}>"
    msg["To"] = to_email
    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls()
            server.login(SMTP_USER, SMTP_PASSWORD)
            server.sendmail(SMTP_USER, [to_email], msg.as_string())
        return True
    except Exception as e:  # noqa: BLE001 — best-effort send
        print(f"WARNING: failed to send {error_context}: {e}")
        return False


def send_space_request_alert(
    name, email, phone, space, event_type, guest_count, preferred_date, notes, created_at, spend=None
) -> bool:
    """Alert the café when someone submits a space-rental inquiry. Goes to
    BOOKING_ALERT_EMAIL, or the café's own Gmail (SMTP_USER) if that's unset."""
    to = os.getenv("BOOKING_ALERT_EMAIL") or SMTP_USER
    if not to:
        return False

    def esc(s):
        return (str(s) if s not in (None, "") else "—").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    if spend is None:
        booking_label = "&mdash;"
    elif spend > 0:
        booking_label = f"Dining spend &#8358;{spend:,} (free venue)"
    else:
        booking_label = "Space rental only"

    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;color:#2b1d22;max-width:520px">
      <h2 style="color:#c23f68;margin-bottom:4px">New space-rental inquiry</h2>
      <p style="margin-top:0"><strong>{esc(name)}</strong> &lt;{esc(email)}&gt;</p>
      <table cellpadding="6" style="border-collapse:collapse;font-size:14px">
        <tr><td style="color:#6b5763">Phone</td><td><strong>{esc(phone)}</strong></td></tr>
        <tr><td style="color:#6b5763">Space</td><td><strong>{esc(space)}</strong></td></tr>
        <tr><td style="color:#6b5763">Event type</td><td>{esc(event_type)}</td></tr>
        <tr><td style="color:#6b5763">Guests</td><td>{esc(guest_count)}</td></tr>
        <tr><td style="color:#6b5763">Booking</td><td>{booking_label}</td></tr>
        <tr><td style="color:#6b5763">Preferred date</td><td>{esc(preferred_date)}</td></tr>
        <tr><td style="color:#6b5763">Notes</td><td>{esc(notes)}</td></tr>
      </table>
      <p style="color:#6b5763;font-size:12.5px">Submitted {created_at:%d %b %Y, %H:%M}. Also in Flow → Space requests.</p>
    </div>
    """
    return _send(to, f"New space inquiry — {name} ({space})", html, "space request alert")


_POTTERY_TIMES = {"10:00": "10:00 AM", "12:00": "12:00 PM", "14:00": "2:00 PM"}


def send_pottery_confirmation(name, email, booking_date, time_slot, session_type, seats, amount) -> bool:
    """Confirm a paid pottery booking to the customer."""
    when = booking_date.strftime("%A, %d %B %Y") if hasattr(booking_date, "strftime") else str(booking_date)
    t = _POTTERY_TIMES.get(time_slot, time_slot)
    kind = "Private session" if session_type == "private" else f"Public session · {seats} {'person' if seats == 1 else 'people'}"
    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;color:#2b1d22;max-width:520px">
      <h2 style="color:#b5713e">Your pottery session is booked 🏺</h2>
      <p>Hi {name.split(' ')[0]}, your spot at Strobriē is confirmed.</p>
      <table cellpadding="6" style="border-collapse:collapse;font-size:15px">
        <tr><td style="color:#6b5763">Date</td><td><strong>{when}</strong></td></tr>
        <tr><td style="color:#6b5763">Time</td><td><strong>{t}</strong> (2 hours)</td></tr>
        <tr><td style="color:#6b5763">Session</td><td>{kind}</td></tr>
        <tr><td style="color:#6b5763">Paid</td><td>{_fmt_naira(amount)}</td></tr>
      </table>
      <p style="color:#6b5763">See you at the studio! Reply to this email if you need to make a change.</p>
      <p style="color:#6b5763;font-size:12.5px">Strobriē By Joanne</p>
    </div>
    """
    return _send(email, "Your Strobriē pottery session is booked", html, "pottery confirmation")


def send_pottery_ready(name, email) -> bool:
    """Let a customer know their fired pots are ready to collect."""
    first = name.split(" ")[0] if name else "there"
    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;color:#2b1d22;max-width:520px">
      <h2 style="color:#b5713e">Your pottery is ready to collect 🏺</h2>
      <p>Hi {first}, good news — your pieces are out of the kiln and ready for pick-up at Strobriē.</p>
      <p>Pop by any time we're open to collect them. We're at <strong>HFIA Garden, Off Tafawa Balewa Way, Garki, Abuja</strong>.</p>
      <p style="color:#6b5763">Reply to this email or call us if you'd like to arrange a time.</p>
      <p style="color:#6b5763;font-size:12.5px">See you soon,<br/>Strobriē By Joanne</p>
    </div>
    """
    return _send(email, "Your Strobriē pottery is ready to collect 🏺", html, "pottery ready")


def send_pottery_reschedule(name, email, old_date, old_slot, new_date, new_slot, session_type, seats) -> bool:
    """Let a customer know their pottery session has been moved to a new time."""
    def _when(d):
        return d.strftime("%A, %d %B %Y") if hasattr(d, "strftime") else str(d)
    old_when, new_when = _when(old_date), _when(new_date)
    old_t = _POTTERY_TIMES.get(old_slot, old_slot)
    new_t = _POTTERY_TIMES.get(new_slot, new_slot)
    kind = "Private session" if session_type == "private" else f"Public session · {seats} {'person' if seats == 1 else 'people'}"
    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;color:#2b1d22;max-width:520px">
      <h2 style="color:#b5713e">Your pottery session has moved 🏺</h2>
      <p>Hi {name.split(' ')[0]}, your Strobriē pottery session has been rescheduled. Here are the new details:</p>
      <table cellpadding="6" style="border-collapse:collapse;font-size:15px">
        <tr><td style="color:#6b5763">New date</td><td><strong>{new_when}</strong></td></tr>
        <tr><td style="color:#6b5763">New time</td><td><strong>{new_t}</strong> (2 hours)</td></tr>
        <tr><td style="color:#6b5763">Session</td><td>{kind}</td></tr>
      </table>
      <p style="color:#6b5763;font-size:13px">Previously: {old_when} at {old_t}. Your payment carries over — nothing more to pay.</p>
      <p style="color:#6b5763">See you at the studio! Reply to this email if the new time doesn't work for you.</p>
      <p style="color:#6b5763;font-size:12.5px">Strobriē By Joanne</p>
    </div>
    """
    return _send(email, "Your Strobriē pottery session has been rescheduled", html, "pottery reschedule")


def send_space_inquiry_ack(name, email, space, preferred_date) -> bool:
    """Acknowledge a space-rental inquiry to the customer."""
    when = preferred_date.strftime("%A, %d %B %Y") if hasattr(preferred_date, "strftime") else str(preferred_date)
    nice_space = str(space).replace("_", " ").title()
    html = f"""
    <div style="font-family:Arial,Helvetica,sans-serif;color:#2b1d22;max-width:520px">
      <h2 style="color:#b5713e">We got your request 🎉</h2>
      <p>Hi {name.split(' ')[0]}, thanks for your interest in hosting at Strobriē.</p>
      <p>We've received your inquiry for <strong>{nice_space}</strong> around <strong>{when}</strong> and
      will reach out shortly to talk through the details.</p>
      <p style="color:#6b5763;font-size:12.5px">Strobriē By Joanne</p>
    </div>
    """
    return _send(email, "We received your Strobriē space inquiry", html, "space inquiry ack")


def _build_ticket_email_html(ticket: pos_models.Ticket, quantity: int = 1) -> str:
    event = ticket.event
    tier = ticket.tier
    date_line = event.date.strftime("%A, %d %B %Y") + (f" — {event.time}" if event.time else "")
    spots_word = "spot" if quantity == 1 else "spots"
    booked_line = (
        f"Payment confirmed — your spot for {event.name} is booked."
        if quantity == 1
        else f"Payment confirmed — your {quantity} spots for {event.name} are booked."
    )
    tier_line = (
        f"{tier.name} — {_fmt_naira(tier.price)}"
        if quantity == 1
        else f"{tier.name} &times; {quantity} {spots_word} — {_fmt_naira(tier.price * quantity)}"
    )
    return f"""
    <div style="font-family:-apple-system,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;color:#1a1a1a;">
      <h1 style="font-size:1.4rem;color:#1a1a1a;margin-bottom:4px;">You're in, {ticket.buyer_name}!</h1>
      <p style="color:#2f7d4f;font-weight:600;margin-top:0;">
        {booked_line}
      </p>
      <div style="background:#fdf2ed;border-radius:16px;padding:20px;margin-top:16px;">
        <h2 style="font-size:1.1rem;color:#c2477a;margin-top:0;">{event.name}</h2>
        <p style="margin:0;font-size:14px;">{date_line}</p>
        <p style="margin:8px 0 0;font-size:14px;">{tier_line}</p>
        {f'<p style="margin:10px 0 0;font-size:13px;color:#555;">{event.description}</p>' if event.description else ""}
      </div>
      <p style="margin-top:16px;font-size:13px;font-weight:600;">
        Show this email at check-in as proof of payment.
      </p>
      <p style="margin-top:20px;font-size:13px;color:#6b6b6b;">
        Questions about your booking?
        <a href="{_whatsapp_link(f"Hi Strobriē! I have a question about my {event.name} booking (ticket #{ticket.id}).")}" style="color:#c2477a;font-weight:600;text-decoration:none;">
          Message us on WhatsApp
        </a>.
      </p>
      <p style="margin-top:24px;font-size:13px;color:#6b6b6b;">— Strobriē By Joanne</p>
    </div>
    """


def send_ticket_confirmation_email(ticket: pos_models.Ticket, quantity: int = 1) -> bool:
    if not ticket.buyer_email:
        return False
    return _send(
        to_email=ticket.buyer_email,
        subject=f"You're in — {ticket.event.name}",
        html=_build_ticket_email_html(ticket, quantity),
        error_context=f"ticket confirmation email for ticket #{ticket.id}",
    )
