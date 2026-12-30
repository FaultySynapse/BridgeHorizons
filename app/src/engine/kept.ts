/** Something in WebAssembly memory that is slow to make, kept for as long as it is asked for. */
export class Kept<T extends { free(): void }> {
  private key: string | null = null;
  private value: T | null = null;

  /** The value for this key. Makes it with `make` if the last one was for another key. */
  get(key: string, make: () => T): T {
    if (this.value && this.key === key) return this.value;
    // First, because there may not be room for two.
    this.drop();
    this.value = make();
    this.key = key;
    return this.value;
  }

  drop(): void {
    const { value } = this;
    this.value = null;
    try {
      value?.free();
    } catch {
      // After a crash the core still counts it as in use. Leaking it beats failing for good.
    }
  }
}
