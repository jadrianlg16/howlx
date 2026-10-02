"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";

interface NavElementProps {
  label: string;
  isSelected: boolean;
  href: string;
  icon?: LucideIcon;
  isLandingPage?: boolean;
  isScrolled?: boolean;
}

const NavElement = ({
  label,
  isSelected,
  href,
  icon: Icon,
  isLandingPage = false,
  isScrolled = false,
}: NavElementProps) => {
  const getButtonClasses = () => {
    // Icon-only below lg. Four labelled routes at min-w-36, plus the logo
    // and the account menu, need about 1,000px: on a 768px tablet they
    // pushed the menu off-screen. Every route has an icon.
    const baseClasses =
      "group flex items-center justify-center gap-0 lg:gap-2 px-3 py-2 md:px-6 md:py-4 lg:px-8 " +
      "rounded-full text-sm font-medium transition-all duration-300 ease-out " +
      "md:hover:scale-105 min-w-0 lg:min-w-36";

    if (isLandingPage && !isScrolled) {
      // Transparent navbar on landing page
      if (isSelected) {
        return `${baseClasses} bg-[#B351FF]/60 text-white shadow-lg backdrop-blur-md`;
      } else {
        return `${baseClasses} bg-[#B351FF]/10 text-white/90 hover:bg-[#B351FF]/20 hover:text-white backdrop-blur-md border border-[#B351FF]/20`;
      }
    } else {
      // Normal navbar or scrolled state
      if (isSelected) {
        return `${baseClasses} bg-[#B351FF] text-white shadow-lg`;
      } else {
        return `${baseClasses} bg-gray-100 text-gray-700 hover:bg-[#B351FF]/10 hover:text-[#B351FF]`;
      }
    }
  };

  return (
    <Link
      href={href}
      aria-current={isSelected ? "page" : undefined}
      className={getButtonClasses()}
    >
      {Icon && <Icon className="h-5 w-5 lg:h-4 lg:w-4" />}
      {/* The label still exists for screen readers on mobile. */}
      <span className="sr-only lg:not-sr-only">{label}</span>
    </Link>
  );
};

export default NavElement;
