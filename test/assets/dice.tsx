import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import IslandDice from "../../src/components/IslandDice";

type Faces = [number, number];
const harness = window as typeof window & {
  submissions: number;
  showRoll: (faces: Faces, resume: boolean) => void;
  startTurn: (remote?: string) => void;
};
harness.submissions = 0;
function Fixture() {
  const [roll, setRoll] = useState<{ id: string; dice: Faces } | null>(null);
  const [syncKey, setSyncKey] = useState(0);
  const [myTurn, setMyTurn] = useState(true);
  const [shakingPlayer, setShakingPlayer] = useState<string>();
  harness.startTurn = remote => {
    setMyTurn(!remote);
    setShakingPlayer(remote);
  };
  harness.showRoll = (faces, resume) => {
    if (resume) setSyncKey(v => v + 1);
    setMyTurn(false);
    setShakingPlayer(undefined);
    setRoll({ id: crypto.randomUUID(), dice: faces });
  };
  const rapid = new URLSearchParams(location.search).has("rapid");
  return <IslandDice roll={roll} rapid={rapid} shakingPlayer={shakingPlayer}
    canRoll={myTurn && !rapid} syncKey={syncKey} onRoll={() => { harness.submissions++; }} />;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
