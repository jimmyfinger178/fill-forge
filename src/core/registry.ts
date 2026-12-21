// Generic registry used for generators, profiles and fill strategies.
// Extending Dummy Deck = registering a new item; the core is never rewritten.

export interface Identifiable {
  id: string;
}

export class Registry<T extends Identifiable> {
  private readonly items = new Map<string, T>();

  register(item: T): this {
    if (this.items.has(item.id)) {
      throw new Error(`Registry: duplicate id "${item.id}"`);
    }
    this.items.set(item.id, item);
    return this;
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  require(id: string): T {
    const item = this.items.get(id);
    if (!item) throw new Error(`Registry: unknown id "${id}"`);
    return item;
  }

  list(): T[] {
    return [...this.items.values()];
  }

  ids(): string[] {
    return [...this.items.keys()];
  }

  get size(): number {
    return this.items.size;
  }
}
