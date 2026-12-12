export interface RobberMove {
  from: string;
  to: string;
  started: number;
}

export const ROBBER_MOVE_MS = 900;

// Both boards follow the same clock, even if the player switches views mid-jump.
export function robberFlight(started: number, now: number) {
  const t = Math.max(0, Math.min(1, (now - started) / ROBBER_MOVE_MS));
  const airborne = Math.min(1, t / .75);
  const landing = Math.max(0, (t - .75) * 4);
  const bounce = Math.min(1, landing / .68);
  return {
    travel: airborne * airborne * (3 - 2 * airborne),
    height: 4 * airborne * (1 - airborne) + .35 * bounce * (1 - bounce),
    landing,
  };
}
