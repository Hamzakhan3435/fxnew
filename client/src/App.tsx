import { useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { Layout } from "./components";
import { CalendarPage } from "./Calendar";
import {
  AboutPage, ContactPage, DisclaimerPage, NewsPage, NotFoundPage,
  PrivacyPage, TermsPage, WatchlistPage
} from "./Pages";
import { AdminPage, AuthPage, EventPage, IndicatorPage, IndicatorsPage } from "./ExtraPages";
import { LearnPage, MarketsPage, SignalsPage } from "./MarketPages";

/** Browser notifications for watched events, only while the app is open and permission is granted. */
function AlertWatcher() {
  const alerts = useQuery({ queryKey: ["alerts"], queryFn: api.alerts, refetchInterval: 60_000 });
  const watchlist = useQuery({ queryKey: ["watchlist"], queryFn: api.watchlist, refetchInterval: 60_000 });

  useEffect(() => {
    const preference = alerts.data?.data;
    const events = watchlist.data?.data ?? [];
    if (!preference?.enabled || !("Notification" in window) || Notification.permission !== "granted") return;
    const check = () => {
      const now = Date.now();
      for (const event of events) {
        const startsInMs = new Date(event.scheduledAt).getTime() - now;
        const windowMs = preference.minutesBefore * 60_000;
        if (startsInMs < 0 || startsInMs > windowMs) continue;
        if (preference.impacts.length && !preference.impacts.includes(event.impact)) continue;
        if (preference.currencies.length && !preference.currencies.includes(event.currency)) continue;
        const key = `meridian-notified-${event.id}`;
        if (sessionStorage.getItem(key)) continue;
        sessionStorage.setItem(key, "1");
        new Notification(`${event.currency} ${event.title}`, {
          body: `Releases in about ${Math.max(1, Math.round(startsInMs / 60_000))} minutes.`
        });
      }
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [alerts.data, watchlist.data]);

  return null;
}

export default function App() {
  useEffect(() => {
    const domain = import.meta.env.VITE_PLAUSIBLE_DOMAIN;
    if (!domain || document.querySelector("script[data-plausible]")) return;
    const script = document.createElement("script");
    script.defer = true;
    script.dataset.plausible = "true";
    script.dataset.domain = domain;
    script.src = "https://plausible.io/js/script.js";
    document.head.appendChild(script);
  }, []);
  return (
    <Layout>
      <AlertWatcher />
      <Routes>
        <Route path="/" element={<CalendarPage />} />
        <Route path="/news" element={<NewsPage />} />
        <Route path="/signals" element={<SignalsPage />} />
        <Route path="/markets" element={<MarketsPage />} />
        <Route path="/learn" element={<LearnPage />} />
        <Route path="/watchlist" element={<WatchlistPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/indicators" element={<IndicatorsPage />} />
        <Route path="/indicators/:slug" element={<IndicatorPage />} />
        <Route path="/events/:id" element={<EventPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/disclaimer" element={<DisclaimerPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
