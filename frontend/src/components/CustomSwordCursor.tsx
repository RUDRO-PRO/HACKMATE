'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const INTERACTIVE_SELECTOR = 'a, button, [role="button"], select, summary';

export default function CustomSwordCursor() {
  const [active, setActive] = useState(false);
  const portalRef = useRef<HTMLDivElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const isTouch =
      window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    if (isTouch || !mq.matches) return;

    setActive(true);
    document.documentElement.classList.add('sword-cursor-active');

    let isDown = false;
    let isHover = false;
    let hasMoved = false;

    const applyInnerTransform = (): void => {
      const inner = innerRef.current;
      if (!inner) return;
      if (isDown) {
        inner.style.transform = 'rotate(-18deg) scale(0.92)';
      } else if (isHover) {
        inner.style.transform = 'rotate(8deg) scale(1.08)';
      } else {
        inner.style.transform = 'rotate(0deg) scale(1)';
      }
    };

    const syncHover = (target: EventTarget | null): void => {
      const nextHover =
        target instanceof Element && target.closest(INTERACTIVE_SELECTOR) !== null;
      if (nextHover !== isHover) {
        isHover = nextHover;
        applyInnerTransform();
      }
    };

    const onPointerMove = (e: PointerEvent): void => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      hasMoved = true;
      const outer = outerRef.current;
      if (outer) {
        outer.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
        outer.style.opacity = '1';
      }
      syncHover(e.target);
    };

    const onPointerOver = (e: PointerEvent): void => {
      syncHover(e.target);
    };

    const onPointerDown = (e: PointerEvent): void => {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      isDown = true;
      applyInnerTransform();
    };

    const onPointerUp = (): void => {
      if (!isDown) return;
      isDown = false;
      applyInnerTransform();
    };

    const onMouseOut = (e: MouseEvent): void => {
      if (!e.relatedTarget) {
        const outer = outerRef.current;
        if (outer) outer.style.opacity = '0';
        isDown = false;
        applyInnerTransform();
      }
    };

    const onMouseEnter = (): void => {
      const outer = outerRef.current;
      if (outer && hasMoved) outer.style.opacity = '1';
    };

    const onBlur = (): void => {
      isDown = false;
      isHover = false;
      applyInnerTransform();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerover', onPointerOver, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    window.addEventListener('blur', onBlur);
    window.addEventListener('mouseout', onMouseOut);
    document.addEventListener('mouseenter', onMouseEnter);

    return () => {
      document.documentElement.classList.remove('sword-cursor-active');
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerover', onPointerOver);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseout', onMouseOut);
      document.removeEventListener('mouseenter', onMouseEnter);
    };
  }, []);

  useEffect(() => {
    const root = portalRef.current;
    if (!active || !root) return;
    const body = document.body;
    const keepLast = () => {
      if (root.parentNode === body && body.lastChild !== root) body.appendChild(root);
    };
    keepLast();
    const observer = new MutationObserver(keepLast);
    observer.observe(body, { childList: true });
    return () => observer.disconnect();
  }, [active]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div ref={portalRef} aria-hidden="true"
      style={{ position: 'fixed', inset: 0, zIndex: 2147483647, pointerEvents: 'none' }}>
    <div
      ref={outerRef}
      aria-hidden="true"
      className="absolute top-0 left-0 pointer-events-none select-none"
      style={{
        opacity: 0,
        transform: 'translate3d(-100px, -100px, 0)',
        willChange: 'transform',
      }}
    >
      <div
        ref={innerRef}
        className="sword-cursor-inner"
        style={{
          transformOrigin: '0px 0px',
          transform: 'rotate(0deg) scale(1)',
          willChange: 'transform',
        }}
      >
        <svg
          width="28"
          height="28"
          viewBox="0 0 32 32"
          fill="none"
          style={{ display: 'block', overflow: 'visible' }}
        >
          <path
            d="M0 0L7 2L17.5 12.5L12.5 17.5L2 7Z"
            fill="#F15A14"
            stroke="#111111"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M3 3L6.6 4L14.8 12.2L12.7 14.3Z" fill="#FFFFFF" />
          <path
            d="M18.5 8L21.5 11L11 21.5L8 18.5Z"
            fill="#FFFFFF"
            stroke="#111111"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M17 14.5L23 20.5L20.5 23L14.5 17Z"
            fill="#111111"
            stroke="#111111"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle
            cx="23.5"
            cy="23.5"
            r="3"
            fill="#F15A14"
            stroke="#111111"
            strokeWidth="2.2"
          />
        </svg>
      </div>
    </div>
    </div>,
    document.body,
  );
}
