// Stands in for next/link in the app (vite.config.ts): a link that shows another screen without loading a page.
import type { ComponentProps, MouseEvent } from "react";
import { navigate } from "../router";

export default function Link({ href, prefetch: _, onClick, ...rest }: ComponentProps<"a"> & { href: string; prefetch?: boolean }) {
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    event.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={go} {...rest} />;
}
