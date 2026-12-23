import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import "./index.css";
// PosLayout is kept eager because PosOpsRoute (a named export) is used to wrap
// routes synchronously below. Every other page is lazy-loaded so it ships as its
// own chunk and only downloads when its route is visited — a public visitor no
// longer pulls the till and shop code, and Flow no longer pulls the marketing site.
import PosLayout, { PosOpsRoute } from "./pos/PosLayout.jsx";
const App = lazy(() => import("./App.jsx"));
const Home = lazy(() => import("./pages/Home.jsx"));
const Menu = lazy(() => import("./pages/Menu.jsx"));
const Events = lazy(() => import("./pages/Events.jsx"));
const EventTicketConfirmation = lazy(() => import("./pages/EventTicketConfirmation.jsx"));
const Space = lazy(() => import("./pages/Space.jsx"));
const Visit = lazy(() => import("./pages/Visit.jsx"));
const Pottery = lazy(() => import("./pages/Pottery.jsx"));
const PotteryConfirmation = lazy(() => import("./pages/PotteryConfirmation.jsx"));
const PosSell = lazy(() => import("./pos/pages/Sell.jsx"));
const PosWaste = lazy(() => import("./pos/pages/Waste.jsx"));
const PosCustomers = lazy(() => import("./pos/pages/Customers.jsx"));
const PosEvents = lazy(() => import("./pos/pages/Events.jsx"));
const PosEventDetail = lazy(() => import("./pos/pages/EventDetail.jsx"));
const PosInventory = lazy(() => import("./pos/pages/Inventory.jsx"));
const PosReports = lazy(() => import("./pos/pages/Reports.jsx"));
const PosProducts = lazy(() => import("./pos/pages/Products.jsx"));
const PosOrders = lazy(() => import("./pos/pages/Orders.jsx"));
const PosPottery = lazy(() => import("./pos/pages/Pottery.jsx"));
const PosSpaceRequests = lazy(() => import("./pos/pages/SpaceRequests.jsx"));
const PosRequisitions = lazy(() => import("./pos/pages/Requisitions.jsx"));
const PosMarketList = lazy(() => import("./pos/pages/MarketList.jsx"));
const PosMenuSorter = lazy(() => import("./pos/pages/MenuSorter.jsx"));
const PosCashDrawer = lazy(() => import("./pos/pages/CashDrawer.jsx"));
const ShopLayout = lazy(() => import("./shop/ShopLayout.jsx"));
const Catalog = lazy(() => import("./shop/pages/Catalog.jsx"));
const ProductDetail = lazy(() => import("./shop/pages/ProductDetail.jsx"));
const Cart = lazy(() => import("./shop/pages/Cart.jsx"));
const Checkout = lazy(() => import("./shop/pages/Checkout.jsx"));
const OrderConfirmation = lazy(() => import("./shop/pages/OrderConfirmation.jsx"));
import { isShopHost } from "./shop/shopBase.js";
import { isFlowHost, posPath, ordersEnabled } from "./pos/posBase.js";
import { pageView, startPixel } from "./metaPixel.js";

startPixel();

// Offline support is only for Flow (the till). The public site and shop should
// always be fresh, so we register the service worker on the Flow host only and
// actively unregister any that lingered on the other hosts (it used to register
// everywhere, which made the marketing site cache a stale version).
if ("serviceWorker" in navigator) {
  if (isFlowHost) {
    window.addEventListener("load", () => {
      const notify = (reg) => {
        window.__flowSwReg = reg;
        window.dispatchEvent(new Event("flow-update-available"));
      };
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          if (reg.waiting && navigator.serviceWorker.controller) notify(reg);
          reg.addEventListener("updatefound", () => {
            const sw = reg.installing;
            if (!sw) return;
            sw.addEventListener("statechange", () => {
              if (sw.state === "installed" && navigator.serviceWorker.controller) notify(reg);
            });
          });
        })
        .catch(() => {});
      // When the new worker takes over (after the user taps Update), reload once.
      let reloaded = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (reloaded) return;
        reloaded = true;
        window.location.reload();
      });
    });
  } else {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => regs.forEach((r) => r.unregister()))
      .catch(() => {});
    if (window.caches) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k))).catch(() => {});
  }
}

// A single-page app never reloads between pages, so the pixel's PageView has
// to be sent on every route change rather than once from index.html.
function PixelPageViews() {
  const { pathname } = useLocation();
  useEffect(() => {
    pageView();
  }, [pathname]);
  return null;
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <PixelPageViews />
      <Suspense fallback={<div style={{ padding: 24, color: "#8a7a68" }}>Loading&hellip;</div>}>
      <Routes>
        {!isShopHost && !isFlowHost && (
          <Route path="/" element={<App />}>
            <Route index element={<Home />} />
            <Route path="menu" element={<Menu />} />
            <Route path="events" element={<Events />} />
            <Route path="events/confirmation" element={<EventTicketConfirmation />} />
            <Route path="space" element={<Space />} />
            <Route path="visit" element={<Visit />} />
            <Route path="pottery" element={<Pottery />} />
            <Route path="pottery/confirmation" element={<PotteryConfirmation />} />
          </Route>
        )}
        <Route path={isFlowHost ? "/" : "/pos"} element={<PosLayout />}>
          <Route index element={<Navigate to={posPath("/sell")} replace />} />
          <Route path="sell" element={<PosSell />} />
          <Route path="waste" element={<PosWaste />} />
          <Route path="customers" element={<PosCustomers />} />
          <Route path="events" element={<PosEvents />} />
          <Route path="events/:eventId" element={<PosEventDetail />} />
          <Route
            path="pottery"
            element={
              <PosOpsRoute>
                <PosPottery />
              </PosOpsRoute>
            }
          />
          <Route
            path="space-requests"
            element={
              <PosOpsRoute>
                <PosSpaceRequests />
              </PosOpsRoute>
            }
          />
          <Route
            path="inventory"
            element={
              <PosOpsRoute>
                <PosInventory />
              </PosOpsRoute>
            }
          />
          <Route
            path="requisitions"
            element={
              <PosOpsRoute>
                <PosRequisitions />
              </PosOpsRoute>
            }
          />
          <Route
            path="market"
            element={
              <PosOpsRoute>
                <PosMarketList />
              </PosOpsRoute>
            }
          />
          <Route
            path="menu-sorter"
            element={
              <PosOpsRoute>
                <PosMenuSorter />
              </PosOpsRoute>
            }
          />
          <Route
            path="cash"
            element={
              <PosOpsRoute>
                <PosCashDrawer />
              </PosOpsRoute>
            }
          />
          <Route
            path="reports"
            element={
              <PosOpsRoute>
                <PosReports />
              </PosOpsRoute>
            }
          />
          <Route path="products" element={<PosProducts />} />
          <Route
            path="orders"
            element={
              ordersEnabled ? (
                <PosOpsRoute>
                  <PosOrders />
                </PosOpsRoute>
              ) : (
                <Navigate to={posPath("/sell")} replace />
              )
            }
          />
        </Route>
        <Route path={isShopHost ? "/" : "/shop"} element={<ShopLayout />}>
          <Route index element={<Catalog />} />
          <Route path="product/:productId" element={<ProductDetail />} />
          <Route path="cart" element={<Cart />} />
          <Route path="checkout" element={<Checkout />} />
          <Route path="order-confirmation" element={<OrderConfirmation />} />
        </Route>
      </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
