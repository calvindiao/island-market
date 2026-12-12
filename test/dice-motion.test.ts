import assert from "node:assert/strict";
import { test } from "node:test";
import { DiceMotion, faceNormals, type DiceFaces } from "../src/components/DiceMotion";
import { DiceTrack } from "../src/client/DiceTrack";
import { DICE_ROLL_MS } from "../src/shared/islandTiming";

function swipe(direction: number, aspect = .46) {
  const motion = new DiceMotion();
  motion.resize(aspect);
  motion.grab(0, [1, 1]);
  for (let t = 0; t <= 80; t += 10) motion.drag(t, t * direction, -t * .3, direction, -.3);
  return motion;
}

test("drag drives both dice and the last flick carries through release", () => {
  const slow = swipe(.25);
  const fast = swipe(1.5);
  const left = swipe(-1.5);
  assert.ok(left.dice[1].p.x < slow.dice[1].p.x);
  assert.ok(fast.dice[1].p.x > slow.dice[1].p.x);
  for (const motion of [slow, fast, left]) {
    const poses = motion.dice.map(({ p, q }) => [p.toArray(), q.toArray()]);
    motion.release(80);
    assert.deepEqual(motion.dice.map(({ p, q }) => [p.toArray(), q.toArray()]), poses);
    motion.advance(90);
  }
  assert.ok(left.dice[1].v.x < 0);
  assert.ok(fast.dice[0].v.x > slow.dice[0].v.x);
  assert.ok(fast.dice[0].p.y > slow.dice[0].p.y);
});

test("reversing changes spin, resting the hand dissipates energy and never throws", () => {
  const motion = swipe(1);
  for (let t = 90; t <= 200; t += 10) motion.drag(t, 80 - (t - 80) * 2, 0, -2, 0);
  assert.ok(motion.dice.every(({ spin }) => spin.z > 0));
  for (let t = 210; t < 15_000; t += 16) motion.advance(t);
  assert.equal(motion.phase, "held");
  assert.ok(motion.dice.every(({ spin }) => spin.length() < .001));
});

test("a landscape spectator follows the last flick and bounces at the same points across refresh rates", () => {
  const phone = swipe(1.4);
  const screen = new DiceMotion();
  screen.resize(1.8);
  const track = new DiceTrack();
  track.push(phone.frame(80), 1080);
  screen.watch(track);
  phone.drag(120, 30, -70, -2, -1);
  const launch = phone.release(140)!;
  const faces: DiceFaces = [3, 4];
  screen.playLaunch(1140, JSON.parse(JSON.stringify(launch)), faces);
  const screenStart = 1140 + 65;
  screen.advance(screenStart);
  const check = () => phone.dice.forEach(({ p, q, v }, i) => {
    assert.ok(p.distanceTo(screen.dice[i].p) < 1e-8);
    assert.ok(v.distanceTo(screen.dice[i].v) < 1e-8);
    assert.ok(Math.abs(q.dot(screen.dice[i].q)) > .999999);
  });
  check();
  for (let elapsed = 0; elapsed < DICE_ROLL_MS; elapsed += 50) {
    if (elapsed === 100) phone.resolve(140 + elapsed, faces);
    for (const frame of [9, 17, 25, 34, 42, 50]) phone.advance(140 + elapsed + frame);
    screen.advance(screenStart + elapsed + 50);
    check();
  }
});

test("server faces steer the existing flight without resetting position, velocity or rotation", () => {
  for (const [aspect, latency] of [[.45, 0], [1.6, 130], [.6, 490], [1, 1100]]) {
    for (let left = 1; left <= 6; left++) for (let right = 1; right <= 6; right++) {
      const result: DiceFaces = [left, right];
      const motion = swipe(1.3, aspect);
      motion.release(80);
      const receipt = 80 + latency;
      motion.advance(receipt);
      const state = () => motion.dice.map(({ p, v, spin, q }) => [p.toArray(), v.toArray(), spin.toArray(), q.toArray()]);
      const before = state();
      motion.resolve(receipt, result);
      assert.deepEqual(state(), before);
      motion.advance(receipt + DICE_ROLL_MS);
      motion.dice.forEach(({ p, q, impact }, i) => {
        assert.equal(p.y, 0);
        assert.ok(impact > 0);
        const top = faceNormals[result[i] - 1].clone().applyQuaternion(q);
        assert.ok(top.y > .99999);
      });
      assert.ok(motion.dice[0].p.distanceTo(motion.dice[1].p) >= 1.28);
    }
  }
});
