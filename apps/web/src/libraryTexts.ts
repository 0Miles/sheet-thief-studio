import { AppModal } from "@karyl-chan/ui";

import { strings } from "./strings";

/**
 * The library's own words, in the page's language. The sheets that menus, popovers and selects are
 * on a phone have a close button, and no prop of theirs to name it by: `AppModal`'s own default,
 * in English, is what they get.
 */
export function translateLibrary(): void {
  const { props } = AppModal as unknown as { props: { closeLabel: { default: string } } };
  props.closeLabel.default = strings.close;
}
