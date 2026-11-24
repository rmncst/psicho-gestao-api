export abstract class Entity<TId extends string = string> {
  protected constructor(public readonly id: TId) {}

  equals(other?: Entity<TId>): boolean {
    return !!other && other.constructor === this.constructor && other.id === this.id;
  }
}
