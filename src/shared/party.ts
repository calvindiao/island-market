import { emptyCounts, ISLAND_MODES, SCORE_GOALS } from "./model";
import type { IslandMap, IslandMode, IslandOptions, SeatCount } from "./model";

export const TEAM_NAMES = ["晴日队", "海浪队"] as const;
export const BEACON_STAGES = [["wood", "brick"], ["grain", "wool"], ["ore", "wood"]] as const;
export const BEACON_ROLLS = 22;

// Rescue supplies are exchanged anywhere at 2:1. Ordinary port markers
// would advertise worse rates and attract players to the wrong sites.
export function mapForMode(map: IslandMap, mode?: IslandMode): IslandMap {
  return mode === "beacon" ? {
    ...map, ports: [], robberStartTileId: "", focus: "全桌合作",
    description: "建塔和点灯都需要木材。缺材料时，可用两张相同资源向银行换另一种资源。",
  } : map;
}

export function beaconQuota(seatCount: SeatCount): number {
  return seatCount;
}

export function beaconNeeds(stage: number, seatCount: SeatCount) {
  const needs = emptyCounts();
  for (const resource of BEACON_STAGES[stage] ?? []) needs[resource] = beaconQuota(seatCount);
  return needs;
}

export function validIslandOptions({ mode, goal, interval }: IslandOptions, count: SeatCount) {
  if (mode !== undefined && !ISLAND_MODES.includes(mode)) return false;
  if (goal !== undefined && !SCORE_GOALS.includes(goal)) return false;
  if (interval !== undefined && (![5, 8, 12].includes(interval) ||
    (mode !== "rush" && mode !== "teams" && mode !== "beacon"))) return false;
  if (mode === "teams") return count % 2 === 0 && goal !== 10;
  return mode !== "beacon" || goal === undefined;
}
