"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import NavElement from "./navElement";
import { routes } from "@/app/utils/routes";
import LogoElement from "./logoElement";
import { useSession } from "next-auth/react";
import NavDropdown from "./navDropDown";
import Link from "next/link";

/** Whether `pathname` is `href` or a page below it. */
const isActive = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

const NavBar = () => {
  const [isScrolled, setIsScrolled] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const logged = status === "authenticated";
  const isLandingPage = pathname === "/";

  /**
   * Publish the navbar's real height as --navbar-height.
   *
   * The bar sits in normal flow, so full-height pages below it size
   * themselves as `100vh - var(--navbar-height)`. The height changes with the
   * breakpoint and with font loading, so it is measured, not hardcoded.
   */
  useEffect(() => {
    const node = navRef.current;
    if (!node) return;

    const publish = () => {
      document.documentElement.style.setProperty(
        "--navbar-height",
        `${node.getBoundingClientRect().height}px`,
      );
    };

    publish();

    // border-box, not the default content-box: what changes between
    // breakpoints is the padding, which a content-box observer never sees.
    const observer = new ResizeObserver(publish);
    observer.observe(node, { box: "border-box" });

    // Belt and braces: the height depends on a media query, and a resize
    // can also land after a font swap reflows the bar.
    window.addEventListener("resize", publish);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
    };
  }, [isLandingPage, logged]);

  // Scroll detection for landing page
  useEffect(() => {
    if (!isLandingPage) return;

    const handleScroll = () => {
      const scrollTop = window.scrollY;
      setIsScrolled(scrollTop > 50);
    };

    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, [isLandingPage]);

  // Dynamic classes based on landing page and scroll state
  const getNavbarClasses = () => {
    if (!isLandingPage) {
      // Normal pages - regular styling
      return "w-full flex justify-between items-center gap-2 px-3 md:px-6 py-2 md:py-6 h-auto md:h-24 bg-white border-b border-gray-200 shadow-sm";
    }

    // Landing page - dynamic styling based on scroll
    if (isScrolled) {
      // Scrolled down - normal styling but sticky
      return "fixed top-0 z-50 w-full flex justify-between items-center px-6 py-6 h-24 bg-white/95 backdrop-blur-md border-b border-gray-200 shadow-lg transition-all duration-300";
    } else {
      // At top - transparent
      return "fixed top-0 z-50 w-full flex justify-between items-center px-6 py-6 h-24 bg-transparent transition-all duration-300";
    }
  };

  return (
    <nav
      ref={navRef}
      className={`pb-2 pt-2 md:pb-16 md:pt-16 ${getNavbarClasses()}`}
    >
      {logged ? (
        <>
          <Link href="/">
            <LogoElement
              isLandingPage={isLandingPage}
              isScrolled={isScrolled}
            />
          </Link>

          <div
            className={`flex items-center gap-1 rounded-full border px-2 py-1.5 transition-all duration-300 md:gap-4 md:px-8 md:py-3 ${
              isLandingPage && !isScrolled
                ? "border-white/20 bg-white/10 backdrop-blur-md"
                : "border-gray-200 bg-gray-50"
            }`}
          >
            {routes.map((route) => (
              <NavElement
                key={route.id}
                href={route.href}
                label={route.label}
                isSelected={isActive(pathname, route.href)}
                icon={route.icon}
                isLandingPage={isLandingPage}
                isScrolled={isScrolled}
              />
            ))}
          </div>

          <NavDropdown
            session={session}
            isLandingPage={isLandingPage}
            isScrolled={isScrolled}
          />
        </>
      ) : (
        <Link href="/">
          <LogoElement isLandingPage={isLandingPage} isScrolled={isScrolled} />
        </Link>
      )}
    </nav>
  );
};

export default NavBar;
