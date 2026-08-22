// nav/navbar.tsx
"use client";

import { useState, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import NavElement from "./navElement";
import { routes } from "@/app/utils/routes";
import LogoElement from "./logoElement";
import { useSession } from "next-auth/react";
import NavDropdown from "./navDropDown";
import Link from "next/link";

const NavBar = () => {
    const [selected, setSelected] = useState(0);
    const [isScrolled, setIsScrolled] = useState(false);
    const navRef = useRef<HTMLElement | null>(null);
    const { data: session, status } = useSession();
    const pathname = usePathname();
    const logged = status === "authenticated";
    const isLandingPage = pathname === "/";

    /**
     * Publish the navbar's real height as --navbar-height.
     *
     * The bar sits in normal flow, so a page sized `h-screen` under it makes
     * the document exactly one navbar taller than the viewport: measured at
     * 1280x720 the workspace overflowed by 129px and the AI assistant's input
     * box sat below the fold at load, on every viewport size. Pages that tried
     * to compensate guessed at the height and guessed differently - the
     * workspace used h-screen, the Feedback Manager subtracted 4rem - while
     * the bar's own classes contradict each other (`pt-16 pb-16` beside `py-6`
     * and `h-24`) and it actually renders 129px. Measuring beats guessing.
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

        // border-box, not the default content-box. What changes between
        // breakpoints here is the PADDING (pt-2/pb-2 below md, pt-16/pb-16
        // above it) — the content box barely moves, so a content-box observer
        // never fires and the variable stays at the width it was first
        // measured at. Caught live: resizing from mobile to desktop left
        // --navbar-height at 67px while the bar rendered 129px, and the
        // workspace overflowed by exactly the 62px difference.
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
        <nav ref={navRef} className={`pt-2 pb-2 md:pt-16 md:pb-16 ${getNavbarClasses()}`}>
            {logged ? (
                <>
                    <Link href="/">
                        <LogoElement isLandingPage={isLandingPage} isScrolled={isScrolled} />
                    </Link>
                    
                    <div className={`flex items-center gap-1 md:gap-4 rounded-full px-2 md:px-8 py-1.5 md:py-3 border transition-all duration-300 ${
                        isLandingPage && !isScrolled 
                            ? "bg-white/10 backdrop-blur-md border-white/20" 
                            : "bg-gray-50 border-gray-200 "
                    }`}>
                        {routes.map((route, index) => (
                            <NavElement 
                                id={route.id} 
                                key={index} 
                                href={route.href} 
                                label={route.label} 
                                isSelected={route.id === selected} 
                                setSelected={setSelected}
                                icon={route.icon}
                                isLandingPage={isLandingPage}
                                isScrolled={isScrolled}
                            />
                        ))}
                    </div>
                    
                    <NavDropdown session={session} isLandingPage={isLandingPage} isScrolled={isScrolled} />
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