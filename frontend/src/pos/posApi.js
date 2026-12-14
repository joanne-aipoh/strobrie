const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:8000";

// Till-side payment methods only — the shop's online checkout is Paystack
// card payment exclusively and doesn't use this list.
export const PAYMENT_METHODS = ["Cash", "Moniepoint", "Zenith Transfer"];

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = Array.isArray(body?.detail) ? body.detail[0]?.msg : body?.detail;
    throw new Error(detail || `Request to ${path} failed (${res.status})`);
  }

  if (res.status === 204) return null;
  return res.json();
}

export const posApi = {
  // staff / auth
  listStaff: () => request("/api/pos/staff"),
  setupFirstManager: (data) => request("/api/pos/staff/setup", { method: "POST", body: JSON.stringify(data) }),
  addStaff: (data) => request("/api/pos/staff", { method: "POST", body: JSON.stringify(data) }),
  removeStaff: (id) => request(`/api/pos/staff/${id}`, { method: "DELETE" }),
  resetPin: (id) => request(`/api/pos/staff/${id}/reset-pin`, { method: "POST" }),
  setStaffRole: (id, role) =>
    request(`/api/pos/staff/${id}/role`, { method: "POST", body: JSON.stringify({ role }) }),
  renameStaff: (id, name) =>
    request(`/api/pos/staff/${id}/rename`, { method: "POST", body: JSON.stringify({ name }) }),
  changePin: (staffId, currentPin, newPin) =>
    request("/api/pos/staff/change-pin", {
      method: "POST",
      body: JSON.stringify({ staff_id: staffId, current_pin: currentPin, new_pin: newPin }),
    }),
  login: (staffId, pin) =>
    request("/api/pos/staff/login", { method: "POST", body: JSON.stringify({ staff_id: staffId, pin }) }),

  // sales
  charge: (data) => request("/api/pos/sales", { method: "POST", body: JSON.stringify(data) }),
  listSales: () => request("/api/pos/sales"),
  voidSale: (id, staffId) =>
    request(`/api/pos/sales/${id}/void`, { method: "POST", body: JSON.stringify({ staff_id: staffId }) }),

  // tabs (dine-in orders that haven't been paid for yet)
  listTabs: () => request("/api/pos/tabs"),
  openTab: (data) => request("/api/pos/tabs", { method: "POST", body: JSON.stringify(data) }),
  updateTab: (id, data) => request(`/api/pos/tabs/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  settleTab: (id, data) => request(`/api/pos/tabs/${id}/settle`, { method: "POST", body: JSON.stringify(data) }),
  splitTab: (id, data) => request(`/api/pos/tabs/${id}/split`, { method: "POST", body: JSON.stringify(data) }),
  cancelTab: (id, staffId) =>
    request(`/api/pos/tabs/${id}/cancel`, { method: "POST", body: JSON.stringify({ staff_id: staffId }) }),

  // customers
  listCustomers: (search) => request(`/api/pos/customers${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  lookupCustomer: (phone) => request(`/api/pos/customers/lookup?phone=${encodeURIComponent(phone)}`),
  createCustomer: (data) => request("/api/pos/customers", { method: "POST", body: JSON.stringify(data) }),
  updateCustomer: (id, data) => request(`/api/pos/customers/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteCustomer: (id) => request(`/api/pos/customers/${id}`, { method: "DELETE" }),

  // waste
  listWaste: () => request("/api/pos/waste"),
  logWaste: (data) => request("/api/pos/waste", { method: "POST", body: JSON.stringify(data) }),

  // inventory & recipes
  listInventory: () => request("/api/pos/inventory"),
  restock: (id, qty) => request(`/api/pos/inventory/${id}/restock`, { method: "POST", body: JSON.stringify({ qty }) }),
  // space-rental inquiries
  spaceRequests: () => request("/api/pos/space-requests"),
  setSpaceRequestStatus: (id, status) =>
    request(`/api/pos/space-requests/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  deleteSpaceRequest: (id) => request(`/api/pos/space-requests/${id}`, { method: "DELETE" }),

  // space bookings ledger (confirmed events + money)
  spaceBookings: () => request("/api/pos/space-bookings"),
  addSpaceBooking: (data) => request("/api/pos/space-bookings", { method: "POST", body: JSON.stringify(data) }),
  updateSpaceBooking: (id, data) =>
    request(`/api/pos/space-bookings/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteSpaceBooking: (id) => request(`/api/pos/space-bookings/${id}`, { method: "DELETE" }),

  requisitions: () => request("/api/pos/requisitions"),
  addRequisition: (data) => request("/api/pos/requisitions", { method: "POST", body: JSON.stringify(data) }),
  updateRequisition: (id, data) => request(`/api/pos/requisitions/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  setRequisitionStatus: (id, data) => request(`/api/pos/requisitions/${id}/status`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteRequisition: (id) => request(`/api/pos/requisitions/${id}`, { method: "DELETE" }),

  // cash drawer
  cashMovements: () => request("/api/pos/cash/movements"),
  addCashMovement: (data) => request("/api/pos/cash/movements", { method: "POST", body: JSON.stringify(data) }),
  deleteCashMovement: (id) => request(`/api/pos/cash/movements/${id}`, { method: "DELETE" }),

  // market list / shopping catalog
  marketItems: () => request("/api/pos/market/items"),
  addMarketItem: (data) => request("/api/pos/market/items", { method: "POST", body: JSON.stringify(data) }),
  updateMarketItem: (id, data) => request(`/api/pos/market/items/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteMarketItem: (id) => request(`/api/pos/market/items/${id}`, { method: "DELETE" }),

  // pottery self-booking
  potteryOverview: () => request("/api/pos/pottery/overview"),
  potteryBookings: () => request("/api/pos/pottery/bookings"),
  potteryCourses: () => request("/api/pos/pottery/courses"),
  potterySetBlock: (data) => request("/api/pos/pottery/block", { method: "POST", body: JSON.stringify(data) }),
  potteryRequests: () => request("/api/pos/pottery/requests"),
  potteryHandleRequest: (id) => request(`/api/pos/pottery/requests/${id}/handled`, { method: "POST" }),
  deletePotteryBooking: (id) => request(`/api/pos/pottery/bookings/${id}`, { method: "DELETE" }),
  addPotteryWalkin: (data) => request("/api/pos/pottery/bookings", { method: "POST", body: JSON.stringify(data) }),
  reschedulePotteryBooking: (id, data) =>
    request(`/api/pos/pottery/bookings/${id}/reschedule`, { method: "PATCH", body: JSON.stringify(data) }),
  deletePotteryRequest: (id) => request(`/api/pos/pottery/requests/${id}`, { method: "DELETE" }),
  potteryNotifyReady: (id) => request(`/api/pos/pottery/bookings/${id}/notify-ready`, { method: "POST" }),
  potterySetAttendance: (id, attendance) =>
    request(`/api/pos/pottery/bookings/${id}/attendance`, { method: "PATCH", body: JSON.stringify({ attendance }) }),

  uploadEventImage: (eventId, file) => {
    const form = new FormData();
    form.append("file", file);
    return fetch(`${API_BASE}/api/pos/events/${eventId}/image`, { method: "POST", body: form }).then(async (res) => {
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.detail || `Image upload failed (${res.status})`);
      }
      return res.json();
    });
  },

  getRecipe: (menuItemId) => request(`/api/pos/recipes/${menuItemId}`),
  setRecipe: (menuItemId, lines) =>
    request(`/api/pos/recipes/${menuItemId}`, { method: "PUT", body: JSON.stringify({ lines }) }),

  // ticketed events
  listEvents: () => request("/api/pos/events"),
  getEvent: (id) => request(`/api/pos/events/${id}`),
  createEvent: (data) => request("/api/pos/events", { method: "POST", body: JSON.stringify(data) }),
  updateEvent: (id, data) => request(`/api/pos/events/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteEvent: (id) => request(`/api/pos/events/${id}`, { method: "DELETE" }),
  addTier: (eventId, data) => request(`/api/pos/events/${eventId}/tiers`, { method: "POST", body: JSON.stringify(data) }),
  updateTier: (eventId, tierId, data) =>
    request(`/api/pos/events/${eventId}/tiers/${tierId}`, { method: "PATCH", body: JSON.stringify(data) }),
  removeTier: (eventId, tierId) => request(`/api/pos/events/${eventId}/tiers/${tierId}`, { method: "DELETE" }),
  listTickets: (eventId) => request(`/api/pos/events/${eventId}/tickets`),
  sellTicket: (eventId, data) =>
    request(`/api/pos/events/${eventId}/tickets`, { method: "POST", body: JSON.stringify(data) }),
  checkinTicket: (ticketId) => request(`/api/pos/tickets/${ticketId}/checkin`, { method: "POST" }),
  collectAndCheckin: (ticketId, staffId, paymentMethod) =>
    request(`/api/pos/tickets/${ticketId}/collect-and-checkin`, {
      method: "POST",
      body: JSON.stringify({ staff_id: staffId, payment_method: paymentMethod }),
    }),
};
