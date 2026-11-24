export abstract class ValueObject<TProps> {
  protected constructor(protected readonly props: TProps) {
    Object.freeze(this.props);
  }

  equals(other?: ValueObject<TProps>): boolean {
    return !!other && JSON.stringify(other.props) === JSON.stringify(this.props);
  }
}
