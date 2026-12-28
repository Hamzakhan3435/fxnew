interface Entry { value: unknown; expiresAt: number }

export class TtlCache {
  private store = new Map<string, Entry>();
  constructor(private ttlMs: number) {}
  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry || entry.expiresAt < Date.now()) return undefined;
    return entry.value as T;
  }
  /**
   * Last stored value even after expiry. Public read endpoints serve this
   * when the database is transiently unavailable (Supabase pooler
   * saturation) instead of an error: real previously-fetched data, clearly
   * the same payload visitors just saw, never invented values.
   */
  getStale<T>(key: string): T | undefined {
    return this.store.get(key)?.value as T | undefined;
  }
  set(key: string, value: unknown): void {
    if (this.ttlMs > 0) this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
  /** Expire everything but retain values for stale-on-error fallback. */
  expireAll(): void {
    for (const entry of this.store.values()) entry.expiresAt = 0;
  }
  clear(): void { this.store.clear(); }
}
