/** Keeps the first `cap` items; `truncated` is true only when more than `cap` were given. */
export function takeCapped<T>(items: readonly T[], cap: number): { items: T[]; truncated: boolean } {
  return { items: items.slice(0, cap), truncated: items.length > cap };
}
