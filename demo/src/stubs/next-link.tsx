/**
 * Stands in for `next/link`.
 *
 * Links keep their markup and styling and route through the demo's own
 * two-screen router (see next-navigation.tsx): the navbar's "Llamadas" opens
 * the workspace, the logo goes back to the landing page, and a link to a
 * screen the demo does not include says so instead of breaking.
 */
import React from "react";

import { navigate } from "./next-navigation";

type Props = React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

export default function Link({ href, children, onClick, ...rest }: Props) {
  return (
    <a
      href={href}
      onClick={(event) => {
        event.preventDefault();
        // The link's own handler only runs when there is somewhere to go:
        // the navbar marks a route as selected in it, and highlighting
        // "Dashboard" while the workspace stays on screen would be a lie.
        if (navigate(href)) onClick?.(event);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}
