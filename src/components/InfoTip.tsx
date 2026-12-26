'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

const GAP = 6;
const MARGIN = 8;

/**
 * A small (i) marker that holds explanatory text instead of printing it inline.
 * Hover or keyboard focus shows it; a click pins it open (click again, Esc or a click outside closes it).
 * The bubble is portalled to <body>, so modals and scrolling tables never clip it.
 *
 * Use it for guidance ("how this works", "what happens when you save") — not for data, totals,
 * validation errors or empty states, which must stay visible.
 */
export function InfoTip({
  children,
  label = 'More information',
  className = '',
  width = 'max-w-xs',
}: {
  children: React.ReactNode;
  /** Accessible name of the icon button. */
  label?: string;
  className?: string;
  /** Tailwind max-width of the bubble. */
  width?: string;
}) {
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const open = hover || pinned;

  const close = useCallback(() => {
    setPinned(false);
    setHover(false);
  }, []);

  const place = useCallback(() => {
    const b = btnRef.current?.getBoundingClientRect();
    const t = tipRef.current?.getBoundingClientRect();
    if (!b || !t) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const above = b.bottom + GAP + t.height > vh - MARGIN && b.top - GAP - t.height > MARGIN;
    const top = above ? b.top - GAP - t.height : b.bottom + GAP;
    const left = Math.min(Math.max(MARGIN, b.left + b.width / 2 - t.width / 2), vw - MARGIN - t.width);
    setPos({ top, left, above });
  }, []);

  useLayoutEffect(() => {
    if (open) place();
    else setPos(null);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Close the bubble only — not the modal it sits in.
      e.stopImmediatePropagation();
      close();
      btnRef.current?.focus();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !tipRef.current?.contains(t)) close();
    };
    const onMove = () => place();
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open, close, place]);

  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  const enter = () => {
    window.clearTimeout(hideTimer.current);
    setHover(true);
  };
  // A short delay lets the pointer travel from the icon into the bubble (to select or click a link in it).
  const leave = () => {
    hideTimer.current = window.setTimeout(() => setHover(false), 120);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-expanded={pinned}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          // Inside a <label>, don't let the click reach the input.
          e.preventDefault();
          e.stopPropagation();
          setPinned((p) => !p);
        }}
        onMouseEnter={enter}
        onMouseLeave={leave}
        onFocus={enter}
        onBlur={leave}
        className={`no-print inline-flex shrink-0 items-center justify-center rounded-full align-middle text-slate-400 outline-none hover:text-blue-600 focus-visible:ring-2 focus-visible:ring-blue-400 ${pinned ? 'text-blue-600' : ''} ${className}`}
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {open &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            onMouseEnter={enter}
            onMouseLeave={leave}
            style={{ position: 'fixed', top: pos?.top ?? -9999, left: pos?.left ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
            className={`no-print z-[100] ${width} rounded-lg bg-slate-900 px-3 py-2 text-left text-xs leading-relaxed font-normal tracking-normal whitespace-normal normal-case text-slate-100 shadow-lg`}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
