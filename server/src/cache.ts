interface Entry { value: unknown; expiresAt: number }

export class TtlCache {
  private store = new Map<string, Entry>();
  constructor(private ttlMs: number) {}
  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry || entry.expiresAt < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }
  set(key: string, value: unknown): void {
    if (this.ttlMs > 0) this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }
  clear(): void { this.store.clear(); }
}
