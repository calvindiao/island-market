import type { GameSnapshot, RuleInput } from "../platform/contracts";
import { nextComputerSeat, playComputer } from "./practice";
import { projectView } from "./projection";
import { applyCommand, rollOnDeadline, type Snapshot } from "./rules";
import { chooseAction, chooseDiscard } from "./strategy";

export function isRush(state: GameSnapshot): state is Snapshot & { rush: NonNullable<Snapshot["rush"]> } {
  return state.gameKind === "island" && !!(state as Snapshot).rush;
}

// One alarm covers both the table's absolute deadline and practice moves.
// Never push an existing wake-up back just because a player sent a command.
export function rushWake(state: Snapshot, now: number, previous?: number) {
  if (state.deadlineAt === null || state.pausedRemainingMs !== null) return null;
  if (nextComputerSeat(state) === null) return state.deadlineAt;
  const delay = state.phase === "action" ? 340 : 570;
  return Math.min(state.deadlineAt, previous ?? Infinity, now + delay);
}

export function advanceRush(state: Snapshot, input: RuleInput) {
  if (!state.rush || state.deadlineAt === null || state.pausedRemainingMs !== null) return null;
  if (state.deadlineAt > input.now) return playComputer(state, input);
  if (state.phase === "action") {
    const rolled = rollOnDeadline(state, input);
    return rolled && { state: rolled, seat: state.rush.nextRobber, action: { type: "roll" } as const };
  }

  // The opening and a seven are bounded. A disconnected seat can't strand
  // the other players. Apply the same legal choices as a normal seat.
  const seat = state.phase === "discard" ? state.seats.find(s => state.discards[s.id])?.id : state.actor;
  if (seat == null) return null;
  const view = projectView(state, seat, input.now);
  if (view.viewer !== "player") return null;
  const request = view.you.actions.discard;
  const action = request ? { type: "discard" as const, requestId: request.id, cards: chooseDiscard(view) }
    : chooseAction(view, new Set());
  const result = applyCommand(state, seat, {
    type: "command", id: input.random.id(), gameId: state.gameId, phaseId: state.phaseId, action,
  }, input);
  if (!result.ok) throw new Error("Rush timeout action failed: " + result.error);
  return { state: result.state, seat, action };
}
