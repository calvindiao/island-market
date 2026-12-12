export const RESOURCES = ["wood", "brick", "wool", "grain", "ore"] as const;
export type Resource = (typeof RESOURCES)[number];
export type Counts = Record<Resource, number>;
export type Bundle = Partial<Counts>;
export const ISLAND_MODES = ["classic", "rush", "tide", "teams", "beacon"] as const;
export type IslandMode = (typeof ISLAND_MODES)[number];
export type RollInterval = 5 | 8 | 12;
export const SCORE_GOALS = [10, 15, 16, 17] as const;
export type ScoreGoal = (typeof SCORE_GOALS)[number];
export interface IslandOptions {
  mode?: IslandMode;
  interval?: RollInterval;
  goal?: ScoreGoal;
}
export type SeatCount = 4 | 5 | 6 | 7 | 8;
export type SeatId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type Terrain = Resource | "desert";
export type IslandRulesId = "base_4" | "paired_2025" | "house_37_v1";
export type TurnRole = "primary" | "partner";

const RULES_BY_SEAT_COUNT: Record<SeatCount, IslandRulesId> = {
  4: "base_4", 5: "paired_2025", 6: "paired_2025", 7: "house_37_v1", 8: "house_37_v1",
};

export function islandRulesIdForSeats(seatCount: SeatCount): IslandRulesId {
  return RULES_BY_SEAT_COUNT[seatCount];
}

const RESOURCE_LIMITS: Record<IslandRulesId, number> = { base_4: 19, paired_2025: 24, house_37_v1: 40 };

export function islandResourceLimit(rulesId: IslandRulesId): number {
  return RESOURCE_LIMITS[rulesId];
}

export const RESOURCE_LABEL: Record<Resource, string> = {
  wood: "木材", brick: "砖块", wool: "羊毛", grain: "谷物", ore: "矿石",
};

export const SEAT_STYLES = [
  { color: "#d91c37", symbol: "●", name: "圆形" },
  { color: "#075adb", symbol: "■", name: "方形" },
  { color: "#008456", symbol: "▲", name: "三角形" },
  { color: "#842cce", symbol: "◆", name: "菱形" },
  { color: "#d76100", symbol: "✚", name: "十字形" },
  { color: "#007f99", symbol: "⬢", name: "六边形" },
  { color: "#384157", symbol: "★", name: "星形" },
  { color: "#c12182", symbol: "♥", name: "心形" },
] as const;

export const COSTS = {
  road: { wood: 1, brick: 1 },
  settlement: { wood: 1, brick: 1, wool: 1, grain: 1 },
  city: { grain: 2, ore: 3 },
  development: { wool: 1, grain: 1, ore: 1 },
} satisfies Record<string, Bundle>;

export const PIECE_LIMITS = { road: 15, settlement: 5, city: 4 };
export const WINNING_SCORE = 10;
export const FESTIVAL_PRICE = 6;

export type DevelopmentKind = "knight" | "victory-point" | "road-building" | "year-of-plenty" | "monopoly";
export const DEVELOPMENT_LABEL: Record<DevelopmentKind, string> = {
  knight: "骑士", "victory-point": "胜利点", "road-building": "筑路", "year-of-plenty": "丰收", monopoly: "垄断",
};
export interface DevelopmentCard {
  id: string;
  kind: DevelopmentKind;
  boughtTurn: number;
}

export interface Tile {
  id: string;
  q: number;
  r: number;
  terrain: Terrain;
  number: number | null;
}
export interface Port {
  coastIndex: number;
  tileId: string;
  side: number;
  edgeId: string;
  vertexIds: readonly string[];
  resource: Resource | null;
  ratio: number;
}
export interface IslandMap {
  id: string;
  rulesId: IslandRulesId;
  templateVersion: number;
  name: string;
  focus: string;
  description: string;
  landmark: string;
  robberStartTileId: string;
  tiles: Tile[];
  ports: Port[];
}

export interface Building {
  seat: SeatId;
  kind: "settlement" | "city";
}
export type Phase = "lobby" | "setup-settlement" | "setup-road" | "roll" | "discard" | "robber" | "steal" | "action" | "free-roads" | "finished";
export interface Production {
  tiles: string[];
  gains: number[];
}

export interface Roll {
  production?: Production;
  id: string;
  dice: [number, number];
  seatId: SeatId;
  turn: number;
}

export interface DiscardRequest {
  id: string;
  count: number;
}
interface OfferTerms {
  id: string;
  revision: number;
  phaseId: number;
  from: SeatId;
  give: Bundle;
  want: Bundle;
}
export interface TradeOffer extends OfferTerms {
  to: SeatId;
}
export interface MarketOffer extends OfferTerms {
  responses: Partial<Record<SeatId, "accept" | "decline">>;
}
export interface Theft {
  id: string;
  from: SeatId;
  to: SeatId;
  resource: Resource;
}
export interface Winner {
  seatId: SeatId;
  score: number;
}

export type EventKind = "join" | "start" | "settlement" | "road" | "city" | "roll" | "discard"
  | "robber" | "steal" | "trade" | "bank-trade" | "buy-development" | "play-development"
  | "celebrate" | "tide-trade" | "swap-teams" | "supply" | "gift" | "end-turn" | "pause" | "resume" | "finish";
export interface PublicEvent {
  pieceId?: string;
  kind: EventKind;
  seatId: SeatId;
  targetSeatId?: SeatId;
}
export interface PublicSeat {
  id: SeatId;
  name: string;
  score: number;
  festivals?: number;
  resourceCount: number;
  developmentCount: number;
  knights: number;
  roadLength: number;
}

export interface RushView {
  interval: RollInterval;
  nextRobber: SeatId;
  votes: SeatId[];
}

export interface TideView {
  cargo: [Resource, Resource];
  served: SeatId[];
}

export type TeamId = 0 | 1;
export interface TeamsView {
  sides: TeamId[];
  sent: SeatId[];
  scores: [number, number];
  winner: TeamId | null;
}

export interface BeaconView {
  stage: number;
  needs: Counts;
  rollsLeft: number;
  outcome: "lit" | "storm" | null;
}

export interface PublicState {
  goal?: ScoreGoal;
  rush?: RushView;
  tide?: TideView;
  teams?: TeamsView;
  beacon?: BeaconView;
  protocolVersion: 1;
  gameKind: "island";
  gameId: string;
  version: number;
  mapId: string;
  templateVersion: number;
  seatCount: SeatCount;
  rulesId: IslandRulesId;
  phase: Phase;
  phaseId: number;
  turn: number;
  actor: SeatId | null;
  primarySeatId: SeatId | null;
  secondarySeatId: SeatId | null;
  turnRole: TurnRole;
  setupStep: number | null;
  deadlineAt: number | null;
  pausedRemainingMs: number | null;
  serverNow: number;
  seats: PublicSeat[];
  buildings: Record<string, Building>;
  roads: Record<string, SeatId>;
  robberTileId: string;
  roll: Roll | null;
  awards: { longestRoad: SeatId | null; largestArmy: SeatId | null };
  discarding: SeatId[];
  freeRoadsRemaining: number;
  winner: Winner | null;
  event: PublicEvent | null;
}
export interface AvailableActions {
  canGift?: boolean;
  canSupply?: boolean;
  canCelebrate?: boolean;
  plentyCount?: 0 | 1 | 2;
  developmentPlayed?: true;
  canVote?: boolean;
  canShip?: boolean;
  settlements: string[];
  roads: string[];
  cities: string[];
  robberTiles: string[];
  victims: SeatId[];
  discard: DiscardRequest | null;
  canStart: boolean;
  canRoll: boolean;
  canEnd: boolean;
  canBuyDevelopment: boolean;
  canTrade: boolean;
  canBankTrade: boolean;
  canSkipRoads: boolean;
  canPause: boolean;
  canResume: boolean;
  bankRates: Counts;
  playCardIds: string[];
}
export type TableOffer = Pick<MarketOffer, "from" | "give" | "want">;

export interface PublicView extends PublicState {
  viewer: "public";
  tableOffer?: TableOffer;
  listings?: TableOffer[];
}
export interface PlayerView extends PublicState {
  viewer: "player";
  you: {
    tradeReply?: { seatId: SeatId; accepted: boolean };
    seatId: SeatId;
    host: boolean;
    hand: Counts;
    development: DevelopmentCard[];
    hiddenPoints: number;
    offers: TradeOffer[];
    marketOffer?: MarketOffer;
    listings?: MarketOffer[];
    lastTheft: Theft | null;
    actions: AvailableActions;
  };
}
export type View = PublicView | PlayerView;

export function emptyCounts(): Counts {
  return { wood: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
}
export function countCards(cards: Bundle): number {
  return RESOURCES.reduce((sum, resource) => sum + (cards[resource] ?? 0), 0);
}
// Both the preview and server payment draw one card at a time, breaking ties in
// RESOURCES order. A short hand can only preview the cards already available.
export function festivalCost(hand: Counts): Counts {
  const cost = emptyCounts();
  for (let i = 0; i < FESTIVAL_PRICE; i++) {
    const item = RESOURCES.reduce((best, next) =>
      hand[next] - cost[next] > hand[best] - cost[best] ? next : best);
    if (hand[item] === cost[item]) break;
    cost[item]++;
  }
  return cost;
}
export function canPay(hand: Counts, cost: Bundle): boolean {
  return RESOURCES.every((resource) => hand[resource] >= (cost[resource] ?? 0));
}
