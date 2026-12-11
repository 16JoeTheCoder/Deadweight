export interface Recyclable {
  /** Called when the pool needs this slot back. */
  recycle(): void;
}

/** FIFO ring that caps the number of loose rigid-body debris. */
export class DebrisPool {
  private live: Recyclable[] = [];
  readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = capacity;
  }

  get size(): number {
    return this.live.length;
  }

  add(item: Recyclable): void {
    while (this.live.length >= this.capacity) this.live.shift()!.recycle();
    this.live.push(item);
  }

  remove(item: Recyclable): void {
    const i = this.live.indexOf(item);
    if (i >= 0) this.live.splice(i, 1);
  }
}
