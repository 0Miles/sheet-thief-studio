// The options of an `AppSelectField` from the values it offers, in their order, and the text of each.
import type { SelectOption } from "@karyl-chan/ui";

export function choices<V extends string | number>(values: readonly V[], labelOf: (value: V) => string): SelectOption<V>[] {
  return values.map((value) => ({ value, label: labelOf(value) }));
}
