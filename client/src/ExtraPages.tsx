import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CURRENCIES, IMPACTS, formatValue } from "@meridian/shared";
import { api, type AdminEventInput, type AdminNewsInput } from "./api";
import { supabase, supabaseConfigured } from "./supabase";
import { EmptyState, ErrorState, ImpactBadge, LoadingState } from "./components";
import { formatDateTime, usePageTitle } from "./utils";

const inputClass = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 dark:border-slate-600 dark:bg-slate-800";
const labelClass = "block text-sm font-medium";

export function AuthPage() {
  usePageTitle("Sign in", "Sign in to Meridian FX to save your watchlist and alerts.");
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setUserEmail(data.session?.user.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!supabaseConfigured || !supabase) {
    return (
      <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold">Sign in unavailable</h1>
        <p className="mt-2 text-sm">Supabase Auth is not configured for this deployment yet
          (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).</p>
      </section>
    );
  }

  const client = supabase;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage(null);
    const result = mode === "signin"
      ? await client.auth.signInWithPassword({ email, password })
      : await client.auth.signUp({ email, password });
    if (result.error) {
      setMessage(result.error.message);
    } else if (mode === "signup" && !result.data.session) {
      setMessage("Account created. Check your email to confirm, then sign in.");
    } else {
      navigate("/watchlist");
    }
  };

  return (
    <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-bold">{mode === "signin" ? "Sign in" : "Create account"}</h1>
      {userEmail ? (
        <div className="mt-4 space-y-3 text-sm">
          <p>Signed in as <strong>{userEmail}</strong>.</p>
          <button className="rounded-lg border border-slate-300 px-4 py-2 dark:border-slate-600"
            onClick={() => void client.auth.signOut()}>
            Sign out
          </button>
        </div>
      ) : (
        <form className="mt-4 space-y-4" onSubmit={(e) => void submit(e)}>
          <label className={labelClass}>Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
              className={inputClass} autoComplete="email" />
          </label>
          <label className={labelClass}>Password
            <input type="password" required minLength={8} value={password}
              onChange={(e) => setPassword(e.target.value)} className={inputClass}
              autoComplete={mode === "signin" ? "current-password" : "new-password"} />
          </label>
          {message && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message}</p>}
          <button className="w-full rounded-lg bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800">
            {mode === "signin" ? "Sign in" : "Create account"}
          </button>
          <button type="button" className="w-full text-sm underline"
            onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
            {mode === "signin" ? "Need an account? Create one" : "Already have an account? Sign in"}
          </button>
        </form>
      )}
    </section>
  );
}

export function IndicatorsPage() {
  usePageTitle("Economic Indicators", "What each forex economic indicator means and why traders watch it.");
  const query = useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
  return (
    <section aria-label="Economic indicators">
      <h1 className="text-2xl font-bold">Economic Indicators</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Original explanations of every release on the calendar, with its official source.
      </p>
      <div className="mt-5">
        {query.isLoading && <LoadingState label="Loading indicators" />}
        {query.isError && <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />}
        <ul className="grid gap-4 md:grid-cols-2">
          {(query.data?.data ?? []).map((indicator) => (
            <li key={indicator.slug} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-sm font-semibold">{indicator.currency} · <ImpactBadge impact={indicator.impact} /></p>
              <h2 className="mt-1 font-bold">
                <Link className="underline-offset-2 hover:underline" to={`/indicators/${indicator.slug}`}>
                  {indicator.name}
                </Link>
              </h2>
              <p className="mt-2 line-clamp-3 text-sm text-slate-700 dark:text-slate-300">{indicator.description}</p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Source: {indicator.sourceName}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function IndicatorPage() {
  const { slug = "" } = useParams();
  const query = useQuery({ queryKey: ["indicator", slug], queryFn: () => api.indicator(slug) });
  usePageTitle(query.data?.data.name ?? "Indicator", query.data?.data.description);
  if (query.isLoading) return <LoadingState label="Loading indicator" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const indicator = query.data?.data;
  if (!indicator) return <EmptyState message="Indicator not found." />;
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm font-semibold">{indicator.currency} · <ImpactBadge impact={indicator.impact} />
        {" "}· {indicator.frequency}{indicator.relatedPair ? ` · ${indicator.relatedPair}` : ""}</p>
      <h1 className="mt-2 text-2xl font-bold">{indicator.name}</h1>
      <h2 className="mt-6 font-bold">What it measures</h2>
      <p className="mt-2 text-sm leading-7">{indicator.description}</p>
      <h2 className="mt-6 font-bold">Why traders watch it</h2>
      <p className="mt-2 text-sm leading-7">{indicator.whyItMatters}</p>
      <p className="mt-6 text-sm">
        Official source:{" "}
        <a className="underline" href={indicator.sourceUrl} target="_blank" rel="noreferrer">
          {indicator.sourceName}
        </a>
      </p>
      <p className="mt-4 text-sm">
        <Link className="font-medium text-teal-800 underline dark:text-teal-300"
          to={`/?currency=${indicator.currency}&search=${encodeURIComponent(indicator.name.split(" ").slice(0, 2).join(" "))}`}>
          See upcoming releases on the calendar
        </Link>
      </p>
    </article>
  );
}

export function EventPage() {
  const { id = "" } = useParams();
  const query = useQuery({ queryKey: ["event", id], queryFn: () => api.event(id) });
  usePageTitle(query.data?.data.title ?? "Event", query.data?.data.description);
  if (query.isLoading) return <LoadingState label="Loading event" />;
  if (query.isError) return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  const event = query.data?.data;
  if (!event) return <EmptyState message="Event not found." />;
  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <p className="text-sm font-semibold">{event.currency} · <ImpactBadge impact={event.impact} /></p>
      <h1 className="mt-2 text-2xl font-bold">{event.title}</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{formatDateTime(event.scheduledAt, "UTC-5")}</p>
      <p className="mt-4 text-sm leading-7">{event.description}</p>
      <dl className="mt-5 grid grid-cols-3 gap-3 text-center">
        {([["Actual", event.actual], ["Forecast", event.forecast], ["Previous", event.previous]] as const)
          .map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
              <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="mt-1 text-lg font-bold">{formatValue(value, event.unit)}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-4 text-sm">
        Source: {event.sourceUrl
          ? <a className="underline" href={event.sourceUrl} target="_blank" rel="noreferrer">{event.sourceName}</a>
          : event.sourceName}
        {event.forecastSource ? ` · Forecast: ${event.forecastSource}` : " · No consensus forecast available"}
      </p>
    </article>
  );
}

export function AdminPage() {
  usePageTitle("Admin", "Meridian FX editorial admin panel.");
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  const indicators = useQuery({ queryKey: ["indicators"], queryFn: api.indicators });
  const [notice, setNotice] = useState<string | null>(null);

  const [eventForm, setEventForm] = useState({
    indicatorSlug: "", title: "", currency: "USD", impact: "HIGH",
    scheduledAt: "", referencePeriod: "", actual: "", forecast: "", previous: "",
    unit: "%", sourceName: "", sourceUrl: ""
  });
  const [newsForm, setNewsForm] = useState({
    title: "", summary: "", body: "", sourceName: "Meridian FX", sourceUrl: "",
    currencies: "USD", status: "published" as "draft" | "published"
  });
  const [image, setImage] = useState<{ url: string; publicId: string } | null>(null);

  const refresh = useMutation({
    mutationFn: api.adminRefresh,
    onSuccess: (result) => {
      setNotice(result.data.map((r) => `${r.provider}: ${r.status} (${r.recordsProcessed})`).join(" · "));
      void queryClient.invalidateQueries({ queryKey: ["events"] });
      void queryClient.invalidateQueries({ queryKey: ["news"] });
    },
    onError: (error) => setNotice(error.message)
  });

  const createEvent = useMutation({
    mutationFn: () => {
      const numberOrNull = (value: string) => (value.trim() === "" ? null : Number(value));
      const body: AdminEventInput = {
        indicatorSlug: eventForm.indicatorSlug || null,
        title: eventForm.title,
        currency: eventForm.currency,
        impact: eventForm.impact,
        scheduledAt: new Date(eventForm.scheduledAt).toISOString(),
        referencePeriod: eventForm.referencePeriod || null,
        actual: numberOrNull(eventForm.actual),
        forecast: numberOrNull(eventForm.forecast),
        forecastSource: eventForm.forecast.trim() ? "Manual forecast (admin)" : null,
        previous: numberOrNull(eventForm.previous),
        unit: eventForm.unit,
        sourceName: eventForm.sourceName,
        sourceUrl: eventForm.sourceUrl || null
      };
      return api.adminCreateEvent(body);
    },
    onSuccess: () => setNotice("Event saved."),
    onError: (error) => setNotice(error.message)
  });

  const uploadImage = async (file: File) => {
    const signed = (await api.adminSignUpload(file.type, file.size)).data;
    const form = new FormData();
    form.append("file", file);
    form.append("api_key", signed.apiKey);
    form.append("timestamp", String(signed.timestamp));
    form.append("signature", signed.signature);
    form.append("folder", signed.folder);
    form.append("public_id", signed.publicId);
    form.append("allowed_formats", signed.allowedFormats);
    form.append("overwrite", String(signed.overwrite));
    const response = await fetch(signed.uploadUrl, { method: "POST", body: form });
    if (!response.ok) throw new Error(`Cloudinary upload failed (${response.status})`);
    const result = (await response.json()) as { secure_url: string; public_id: string };
    setImage({ url: result.secure_url, publicId: result.public_id });
    setNotice("Image uploaded to Cloudinary.");
  };

  const createNews = useMutation({
    mutationFn: () => {
      const body: AdminNewsInput = {
        title: newsForm.title,
        summary: newsForm.summary,
        body: newsForm.body,
        sourceName: newsForm.sourceName,
        sourceUrl: newsForm.sourceUrl || null,
        imageUrl: image?.url ?? null,
        cloudinaryPublicId: image?.publicId ?? null,
        currencies: newsForm.currencies.split(",").map((c) => c.trim()).filter(Boolean),
        status: newsForm.status,
        publishedAt: new Date().toISOString()
      };
      return api.adminCreateNews(body);
    },
    onSuccess: () => setNotice("News saved."),
    onError: (error) => setNotice(error.message)
  });

  if (me.isLoading) return <LoadingState label="Checking admin access" />;
  if (me.isError || me.data?.data.role !== "admin") {
    return (
      <section className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold">Admin access required</h1>
        <p className="mt-2 text-sm">
          Sign in with an admin account. Admins are granted server-side via
          app_metadata role or the profiles table — never from the browser.
        </p>
        <Link className="mt-4 inline-block underline" to="/auth">Go to sign in</Link>
      </section>
    );
  }

  const setEvent = (key: keyof typeof eventForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setEventForm((form) => ({ ...form, [key]: e.target.value }));
  const setNews = (key: keyof typeof newsForm) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setNewsForm((form) => ({ ...form, [key]: e.target.value }));

  return (
    <section aria-label="Admin panel" className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Admin</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Add or correct events, forecasts and original news. Manual forecasts are labeled as such.
        </p>
        <button onClick={() => refresh.mutate()} disabled={refresh.isPending}
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
          Refresh official data now
        </button>
        {notice && <p role="status" className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-sm dark:bg-slate-800">{notice}</p>}
      </div>

      <form className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        onSubmit={(e) => { e.preventDefault(); createEvent.mutate(); }}>
        <h2 className="font-bold">Add / correct event</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <label className={labelClass}>Indicator
            <select value={eventForm.indicatorSlug} onChange={setEvent("indicatorSlug")} className={inputClass}>
              <option value="">— none —</option>
              {(indicators.data?.data ?? []).map((i) => (
                <option key={i.slug} value={i.slug}>{i.currency} {i.name}</option>
              ))}
            </select>
          </label>
          <label className={labelClass}>Title
            <input required value={eventForm.title} onChange={setEvent("title")} className={inputClass} />
          </label>
          <label className={labelClass}>Currency
            <select value={eventForm.currency} onChange={setEvent("currency")} className={inputClass}>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className={labelClass}>Impact
            <select value={eventForm.impact} onChange={setEvent("impact")} className={inputClass}>
              {IMPACTS.map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </label>
          <label className={labelClass}>Scheduled at (local time, stored UTC)
            <input required type="datetime-local" value={eventForm.scheduledAt}
              onChange={setEvent("scheduledAt")} className={inputClass} />
          </label>
          <label className={labelClass}>Reference period (e.g. 2026-12)
            <input value={eventForm.referencePeriod} onChange={setEvent("referencePeriod")} className={inputClass} />
          </label>
          <label className={labelClass}>Actual (blank = —)
            <input inputMode="decimal" value={eventForm.actual} onChange={setEvent("actual")} className={inputClass} />
          </label>
          <label className={labelClass}>Forecast (blank = —, manual entry is labeled)
            <input inputMode="decimal" value={eventForm.forecast} onChange={setEvent("forecast")} className={inputClass} />
          </label>
          <label className={labelClass}>Previous
            <input inputMode="decimal" value={eventForm.previous} onChange={setEvent("previous")} className={inputClass} />
          </label>
          <label className={labelClass}>Unit
            <input value={eventForm.unit} onChange={setEvent("unit")} className={inputClass} />
          </label>
          <label className={labelClass}>Source name
            <input required value={eventForm.sourceName} onChange={setEvent("sourceName")} className={inputClass} />
          </label>
          <label className={labelClass}>Source URL
            <input type="url" value={eventForm.sourceUrl} onChange={setEvent("sourceUrl")} className={inputClass} />
          </label>
        </div>
        <button disabled={createEvent.isPending}
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
          Save event
        </button>
      </form>

      <form className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        onSubmit={(e) => { e.preventDefault(); createNews.mutate(); }}>
        <h2 className="font-bold">Publish original news</h2>
        <div className="mt-4 grid gap-4">
          <label className={labelClass}>Title
            <input required value={newsForm.title} onChange={setNews("title")} className={inputClass} />
          </label>
          <label className={labelClass}>Summary
            <textarea value={newsForm.summary} onChange={setNews("summary")} className={inputClass} rows={2} />
          </label>
          <label className={labelClass}>Body (original writing only)
            <textarea value={newsForm.body} onChange={setNews("body")} className={inputClass} rows={6} />
          </label>
          <div className="grid gap-4 md:grid-cols-2">
            <label className={labelClass}>Source name
              <input required value={newsForm.sourceName} onChange={setNews("sourceName")} className={inputClass} />
            </label>
            <label className={labelClass}>Source URL
              <input type="url" value={newsForm.sourceUrl} onChange={setNews("sourceUrl")} className={inputClass} />
            </label>
            <label className={labelClass}>Currencies (comma separated)
              <input value={newsForm.currencies} onChange={setNews("currencies")} className={inputClass} />
            </label>
            <label className={labelClass}>Status
              <select value={newsForm.status} onChange={setNews("status")} className={inputClass}>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </label>
          </div>
          <label className={labelClass}>Image (Cloudinary signed upload, max size enforced server-side)
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" className={inputClass}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void uploadImage(file).catch((error: Error) => setNotice(error.message));
              }} />
          </label>
          {image && <img src={image.url} alt="" className="max-h-48 rounded-lg object-cover" />}
        </div>
        <button disabled={createNews.isPending}
          className="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50">
          Save news
        </button>
      </form>
    </section>
  );
}
