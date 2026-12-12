import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { IslandMap, View } from "../shared/model";
import { DICE_ROLL_MS, HARVEST_MS, RESULT_HOLD_MS } from "../shared/islandTiming";
import { ROBBER_MOVE_MS, type RobberMove } from "./RobberMove";
import { dealCards } from "./dealCards";
import type { Deal } from "./ResourceDeal";

export interface PieceArrival {
  id: string;
  started: number;
}

function useTimedEffect<T extends { started: number }>(duration: number) {
  const [effect, setEffect] = useState<T>();
  useEffect(() => {
    if (!effect) return;
    const timer = window.setTimeout(() => setEffect(undefined), effect.started + duration - performance.now());
    return () => clearTimeout(timer);
  }, [effect, duration]);
  return [effect, setEffect] as const;
}

export function useTableFeedback(view: View, syncKey: number, map: IslandMap, reduced: boolean) {
  const [festival, setFestival] = useTimedEffect<{ seat: number; started: number }>(1800);
  const [piece, setPiece] = useTimedEffect<PieceArrival>(500);
  const [robberMove, setRobberMove] = useTimedEffect<RobberMove>(ROBBER_MOVE_MS);
  const [deal, setDeal] = useTimedEffect<Deal>(2200);
  const [landed, setLanded] = useTimedEffect<{ id: string; syncKey: number; started: number }>(HARVEST_MS);
  const queued = useRef<{ id: string; cards: Deal["cards"] } | undefined>(undefined);
  const diceUntil = useRef(0);
  const previous = useRef({ view, syncKey });
  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { view, syncKey };
    if (prior.syncKey !== syncKey || prior.view.gameId !== view.gameId || document.hidden) {
      setFestival(undefined);
      setPiece(undefined);
      setRobberMove(undefined);
      setLanded(undefined);
      setDeal(undefined);
      queued.current = undefined;
      diceUntil.current = 0;
      return;
    }
    if (prior.view.version === view.version) return;
    const now = performance.now();
    const host = view.seats.find(seat => (seat.festivals ?? 0) > (prior.view.seats[seat.id]?.festivals ?? 0));
    if (host) setFestival({ seat: host.id, started: now });
    const event = view.event;
    const id = event?.pieceId;
    if (id && (prior.view.roads[id] !== view.roads[id] ||
        prior.view.buildings[id]?.kind !== view.buildings[id]?.kind)) {
      setPiece({ id, started: now });
    }
    if (view.roll && prior.view.roll?.id !== view.roll.id) {
      // Capture the buildings at production, before anyone spends the cards.
      queued.current = { id: view.roll.id, cards: dealCards(map, prior.view, view) };
      diceUntil.current = reduced ? 0 : now + DICE_ROLL_MS + RESULT_HOLD_MS;
      setDeal(undefined);
    } else if (event?.kind === "settlement" && prior.view.phase === "setup-settlement") {
      const cards = dealCards(map, prior.view, view);
      if (cards.length) setDeal({ started: now, cards });
    }
    // A bot can move while the seven is still covering the board.
    let jump = robberMove;
    if (prior.view.robberTileId !== view.robberTileId && !reduced) {
      jump = { from: prior.view.robberTileId, to: view.robberTileId, started: Math.max(now, diceUntil.current) };
      setRobberMove(jump);
    }
    // Market replies can retain the previous event without moving another card.
    if (event?.kind === "steal" && event.targetSeatId !== undefined &&
        view.seats[event.targetSeatId].resourceCount < prior.view.seats[event.targetSeatId].resourceCount) {
      const started = Math.max(now, jump ? jump.started + ROBBER_MOVE_MS : 0);
      setDeal({ started, cards: [], theft: { from: event.targetSeatId, to: event.seatId } });
    }
  }, [view, syncKey, map, reduced, robberMove]);
  useLayoutEffect(() => {
    if (!landed || landed.syncKey !== syncKey || queued.current?.id !== landed.id) return;
    const { cards } = queued.current;
    queued.current = undefined;
    if (cards.length && !document.hidden) setDeal({ cards, started: landed.started });
  }, [landed, syncKey]);
  const production = landed && landed.syncKey === syncKey && landed.id === view.roll?.id ? view.roll.production : undefined;
  return {
    piece, festival, deal, robberMove, production, productionStart: production?.tiles.length ? landed?.started : undefined,
    onLanded: (id: string) => setLanded({ id, syncKey, started: performance.now() }),
  };
}
