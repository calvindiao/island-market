import { geometry } from "../shared/maps";
import type { IslandMap, View } from "../shared/model";
import type { Deal } from "./ResourceDeal";

// A single roll can pay several tiles. The server's gains are the limit,
// even when buildings would normally earn more than the bank can pay.
export function dealCards(map: IslandMap, before: View, after: View): Deal["cards"] {
  const board = geometry(map);
  const opening = after.event?.kind === "settlement" && before.phase === "setup-settlement"
    ? after.event.pieceId : undefined;
  const production = before.roll?.id !== after.roll?.id ? after.roll?.production : undefined;
  if (!opening && !production) return [];
  const totals = production ? [...production.gains] : after.seats.map((seat, i) =>
    seat.resourceCount - before.seats[i].resourceCount);
  if (!totals.some(count => count > 0)) return [];
  const sources = production?.tiles ?? board.vertices.get(opening!)?.tiles ?? [];
  const cards: Deal["cards"] = [];
  const own = before.viewer === "player" && after.viewer === "player" && after.version === before.version + 1
    ? { id: after.you.seatId, prior: before.you.hand, remaining: { ...after.you.hand } } : null;
  for (const tileId of sources) {
    const resource = board.tiles.get(tileId)?.terrain;
    if (!resource || resource === "desert" || (!opening && tileId === after.robberTileId)) continue;
    const grants = new Map<number, number>();
    for (const vertex of opening ? [opening] : board.tileVertices.get(tileId) ?? []) {
      const building = after.buildings[vertex];
      if (!building) continue;
      const { seat, kind } = building;
      grants.set(seat, (grants.get(seat) ?? 0) + (kind === "city" ? 2 : 1));
    }
    for (const [seat, amount] of grants) {
      let count = amount;
      if (own && own.id === seat) {
        count = Math.min(count, own.remaining[resource] - own.prior[resource]);
        if (count > 0) own.remaining[resource] -= count;
      }
      if (count > 0) cards.push({ tileId, resource, seat, count });
    }
  }

  // A paid resource shared between players always pays in full. For a
  // single recipient, reserve a card for each paid resource before extras.
  const extras = cards.map(card => {
    const { seat, resource, count } = card;
    const shared = cards.some(other => other.resource === resource && other.seat !== seat);
    const first = cards.find(other => other.resource === resource) === card;
    card.count = Math.min(totals[seat], shared ? count : first ? 1 : 0);
    totals[seat] -= card.count;
    return count - card.count;
  });
  cards.forEach((card, i) => {
    const extra = Math.min(totals[card.seat], extras[i]);
    card.count += extra;
    totals[card.seat] -= extra;
  });
  return cards.filter(card => card.count > 0);
}
