import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { SEAT_STYLES, type Resource } from "../shared/model";
import { SeatEmblem } from "./SeatEmblem";
import { ResourceImage } from "./TableMarket";
import "./ResourceDeal.css";

export type Deal = {
  started: number;
  cards: { tileId: string; seat: number; resource: Resource; count: number }[];
  theft?: { from: number; to: number };
};

function seatTarget(seat: number) {
  return document.querySelector(`#table-roster .score-seat[data-seat="${seat}"] .resource-count`);
}

function handTarget(resource: Resource) {
  const candidates = document.querySelectorAll(`#table-hand [data-resource="${resource}"], .pocket-resource.hand-card--${resource}`);
  return Array.from(candidates).find(element => {
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight;
  });
}

function tileTarget(id: string) {
  return document.querySelector(`#table-board [data-tile-id="${id}"] .tile-token, #table-board [data-island-position="number:${id}"]`);
}

function center(element: Element) {
  const rect = element.getBoundingClientRect();
  // With the board zoomed, a productive tile can lie outside the clipped map.
  const board = element.closest(".island-svg, .island-board3d__stage")?.getBoundingClientRect();
  return {
    x: Math.max(12, board?.left ?? 0, Math.min(innerWidth - 12, board?.right ?? innerWidth, rect.left + rect.width / 2)),
    y: Math.max(12, board?.top ?? 0, Math.min(innerHeight - 12, board?.bottom ?? innerHeight, rect.top + rect.height / 2)),
  };
}

function arc(from: Element, to: Element, index: number) {
  const start = center(from);
  const end = center(to);
  const dx = end.x - start.x, dy = end.y - start.y;
  const bend = Math.min(94, 26 + Math.hypot(dx, dy) * .14);
  const sway = (start.x < innerWidth / 2 ? 1 : -1) * (index % 2 ? .62 : 1);
  return Array.from({ length: 19 }, (_, frame) => {
    const t = frame / 18;
    const lift = 4 * t * (1 - t);
    const x = start.x + dx * t + lift * bend * sway * Math.abs(dy) / (Math.abs(dx) + Math.abs(dy) || 1);
    const y = start.y + dy * t - lift * Math.min(start.y * .45, bend);
    const angle = 15 * sway * (1 - 2 * t);
    return {
      transform: `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${angle}deg) scale(${.46 + .64 * lift})`,
      opacity: Math.min(1, t * 7, (1 - t) * 9),
    };
  });
}

export function ResourceDeal({ deal, viewerSeat }: { deal?: Deal; viewerSeat?: number }) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!deal || !layer.current) return;
    const nodes = Array.from(layer.current.children);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const animations: Animation[] = [];
    let frame = 0;
    function place() {
      animations.splice(0).forEach(animation => animation.cancel());
      if (!deal || document.hidden) return;
      const elapsed = performance.now() - deal.started;
      // Three starting cards can arrive before the next computer builds.
      // Bound the spread on larger tables so every stack has time to land.
      const stagger = Math.min(85, 840 / Math.max(1, nodes.length - 1));
      const flight = 810;
      nodes.forEach((node, i) => {
        const card = deal.cards[i];
        const seat = deal.theft?.to ?? card.seat;
        const hand = !deal.theft && seat === viewerSeat && handTarget(card.resource);
        const destination = hand || seatTarget(seat);
        if (!destination) return;
        const source = deal.theft ? seatTarget(deal.theft.from) : tileTarget(card.tileId);
        const moving = !reduced.matches && source;
        const delay = (deal.theft ? 40 : 125) + stagger * i - elapsed;
        if (moving) {
          animations.push(node.animate(arc(source, destination, i), { duration: flight, delay, easing: "cubic-bezier(.3,.05,.3,1)" }));
        }
        const highlight = { outline: `2px solid ${SEAT_STYLES[seat].color}`, outlineOffset: "2px" };
        animations.push(destination.animate([highlight, highlight], {
          duration: moving ? 300 : 1300, delay: moving ? delay + flight - 100 : -elapsed,
        }));
      });
    }
    // Moving or resizing the page should not restart a deal.
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    schedule();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    reduced.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      animations.forEach(animation => animation.cancel());
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      reduced.removeEventListener("change", schedule);
    };
  }, [deal, viewerSeat]);

  if (!deal) return null;
  const cards = deal.theft ? [{ seat: deal.theft.to, count: 1 }] : deal.cards;
  return createPortal(<div ref={layer} className="resource-deal" aria-hidden="true">
    {cards.map((card, i) => {
      const face = "resource" in card && card.seat === viewerSeat ? card.resource : undefined;
      return <div key={i} className="resource-deal__card" data-seat={card.seat}
        data-side={face ? "front" : "back"} data-stack={card.count > 1 || undefined}
        style={{ "--owner": SEAT_STYLES[card.seat].color } as CSSProperties}>
        {face ? <ResourceImage resource={face} /> : <svg viewBox="-15 -15 30 30"><SeatEmblem seat={card.seat} /></svg>}
        <b>+{card.count}</b>
      </div>;
    })}
  </div>, document.body);
}
