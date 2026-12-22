import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface ViewportChartTooltipProps {
  coordinate?: { x?: number; y?: number };
  preferTop?: boolean;
  children: React.ReactNode;
}

const VIEWPORT_PADDING = 12;
const CURSOR_GAP = 14;
const CURSOR_GAP_TOP = 16;

export const ViewportChartTooltip: React.FC<ViewportChartTooltipProps> = ({
  coordinate,
  preferTop = false,
  children,
}) => {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: 0,
    top: 0,
    ready: false,
  });

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    const box = boxRef.current;
    if (!anchor || !box) return;

    const chartEl = anchor.closest(".recharts-wrapper");
    const chartRect = chartEl ? chartEl.getBoundingClientRect() : anchor.getBoundingClientRect();

    const screenX = chartRect.left + (coordinate?.x ?? 0);
    const screenY = chartRect.top + (coordinate?.y ?? 0);

    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let desiredTop: number;
    if (preferTop) {
      desiredTop = screenY - h - CURSOR_GAP_TOP;
      if (desiredTop < VIEWPORT_PADDING) {
        desiredTop = screenY + CURSOR_GAP_TOP;
      }
    } else {
      desiredTop = screenY + CURSOR_GAP;
      if (desiredTop + h > vh - VIEWPORT_PADDING) {
        desiredTop = screenY - h - CURSOR_GAP;
      }
    }

    const top = Math.max(VIEWPORT_PADDING, Math.min(desiredTop, vh - VIEWPORT_PADDING - h));
    const desiredLeft = screenX - w / 2;
    const left = Math.max(VIEWPORT_PADDING, Math.min(desiredLeft, vw - VIEWPORT_PADDING - w));

    setPos((prev) =>
      prev.ready && prev.left === left && prev.top === top ? prev : { left, top, ready: true }
    );
  }, [coordinate?.x, coordinate?.y, preferTop]);

  useLayoutEffect(() => {
    reposition();
  }, [reposition]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        reposition();
      });
      observer.observe(box);
    }

    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);

    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
    };
  }, [reposition]);

  return (
    <>
      <span ref={anchorRef} className="pointer-events-none block h-0 w-0" />
      {typeof document !== "undefined" &&
        createPortal(
          <div
            ref={boxRef}
            className="pointer-events-none fixed z-[9999]"
            style={{
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              visibility: pos.ready ? "visible" : "hidden",
            }}
          >
            {children}
          </div>,
          document.body
        )}
    </>
  );
};

export default ViewportChartTooltip;
