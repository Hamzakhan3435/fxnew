import { useEffect } from "react";

export const TIMEZONES = [
  { value: "UTC-5", label: "UTC-5 (default)" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/London", label: "London (Europe/London)" },
  { value: "America/New_York", label: "New York (America/New_York)" },
  { value: "Asia/Karachi", label: "Karachi (Asia/Karachi)" },
  { value: "Asia/Tokyo", label: "Tokyo (Asia/Tokyo)" },
  { value: "Australia/Sydney", label: "Sydney (Australia/Sydney)" }
] as const;

function shifted(date: Date, timeZone: string): Date {
  // Fixed UTC-5 display: shift the instant, then format as UTC.
  return timeZone === "UTC-5" ? new Date(date.getTime() - 5 * 60 * 60 * 1000) : date;
}

function zoneOption(timeZone: string): string {
  return timeZone === "UTC-5" ? "UTC" : timeZone;
}

export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zoneOption(timeZone), hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).format(shifted(new Date(iso), timeZone));
}

export function formatDateKey(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zoneOption(timeZone), year: "numeric", month: "2-digit", day: "2-digit"
  }).format(shifted(new Date(iso), timeZone));
}

export function formatDateLabel(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zoneOption(timeZone), weekday: "long", day: "numeric", month: "long", year: "numeric"
  }).format(shifted(new Date(iso), timeZone));
}

export function formatDateTime(iso: string, timeZone: string): string {
  return `${formatDateLabel(iso, timeZone)} · ${formatTime(iso, timeZone)} (${timeZone})`;
}

export function usePageTitle(title: string, description?: string): void {
  useEffect(() => {
    document.title = `${title} — Meridian FX`;
    if (description) {
      document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    }
  }, [title, description]);
}
