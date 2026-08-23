/**
 * Stands in for `next/link`.
 *
 * There is one page here, so every link is inert rather than broken: it keeps
 * its markup and styling and does nothing when clicked.
 */
import React from "react";

type Props = React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

export default function Link({ href, children, onClick, ...rest }: Props) {
  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onClick?.(event);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
