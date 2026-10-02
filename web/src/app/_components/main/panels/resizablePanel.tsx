"use client";

import React, { useEffect, useRef, useState } from "react";

interface Props {
  children: React.ReactNode;
  width: number;
  minWidth: number;
  maxWidth: number;
  side: "left" | "right";
  onResize: (width: number) => void;
  /** Extra classes, so the workspace can show or hide this pane on mobile. */
  className?: string;
}

export const ResizablePanel: React.FC<Props> = ({
  children,
  width,
  minWidth,
  maxWidth,
  side,
  onResize,
  className = "",
}) => {
  // const [width, setWidth] = useState(width);
  const [resizing, setResizing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setResizing(true);
  };

  useEffect(() => {
    const resize = (e: MouseEvent) => {
      if (!resizing || !panelRef.current?.parentElement) return;

      const rect = panelRef.current.parentElement.getBoundingClientRect();
      const newWidth =
        side === "left" ? e.clientX - rect.left : rect.right - e.clientX;

      const constrained = Math.max(minWidth, Math.min(maxWidth, newWidth));
      // setWidth(constrained);
      onResize(constrained);
      // if (onResize) onResize(constrained);
    };

    const stopResize = () => setResizing(false);

    if (resizing) {
      window.addEventListener("mousemove", resize);
      window.addEventListener("mouseup", stopResize);
    }

    return () => {
      window.removeEventListener("mousemove", resize);
      window.removeEventListener("mouseup", stopResize);
    };
  }, [resizing, minWidth, maxWidth, side, onResize]);

  return (
    <div
      ref={panelRef}
      // The width goes through a custom property rather than an inline pixel
      // value, because an inline style beats any class: with style={{width}}
      // no breakpoint can make this pane full-width, which is what a phone
      // needs.
      className={`relative min-h-0 w-full transition-[width] duration-500 ease-in-out md:w-[var(--panel-width)] ${side === "left" ? "md:border-r" : "md:border-l"} border-gray-200 ${className}`}
      style={{ "--panel-width": `${width}px` } as React.CSSProperties}
    >
      {children}
      {/* Drag-to-resize is a pointer affordance: nothing to drag with on a
          touch screen, and the handle sits over the content. */}
      <div
        onMouseDown={startResize}
        className={`absolute top-0 hidden md:block ${side === "left" ? "right-0 -mr-1" : "left-0 -ml-1"} bottom-0 z-10 w-2 cursor-col-resize opacity-0 hover:opacity-100`}
      >
        <div className="mx-auto h-16 w-1 rounded-full bg-purple-400"></div>
      </div>
    </div>
  );
};
