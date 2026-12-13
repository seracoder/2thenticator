// Shared test bootstrap: minimal localStorage/sessionStorage shims for Node,
// so the storage platform module works outside a browser.
class MemStorage {
  #map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.#map.has(key) ? this.#map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.#map.set(String(key), String(value));
  }
  removeItem(key: string): void {
    this.#map.delete(key);
  }
  clear(): void {
    this.#map.clear();
  }
  key(index: number): string | null {
    return [...this.#map.keys()][index] ?? null;
  }
  get length(): number {
    return this.#map.size;
  }
}

const g = globalThis as unknown as Record<string, unknown>;
if (!g.localStorage) g.localStorage = new MemStorage();
if (!g.sessionStorage) g.sessionStorage = new MemStorage();
