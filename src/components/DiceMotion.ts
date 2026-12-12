import { Quaternion, Vector3 } from "three";

export type DiceFaces = [number, number];
const up = new Vector3(0, 1, 0);
export const faceNormals = [
  up, new Vector3(1, 0, 0), new Vector3(0, 0, 1),
  new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0),
];
const axis = new Vector3();
const turn = new Quaternion();

function rotate(q: Quaternion, spin: Vector3, seconds: number) {
  const speed = spin.length();
  if (speed) q.premultiply(turn.setFromAxisAngle(axis.copy(spin).divideScalar(speed), speed * seconds));
}

function body(side: number) {
  return {
    side, p: new Vector3(), v: new Vector3(), spin: new Vector3(),
    q: new Quaternion(), start: new Quaternion(), correction: new Quaternion(),
    impact: 0, duration: 0,
  };
}

// One unit is a die width. x,z run along the felt; p.y is clearance above
// the lowest corner. Both renderers sample this same pair of bodies.
export class DiceMotion {
  readonly dice = [body(-1), body(1)];
  phase: "rest" | "held" | "free" | "landing" = "rest";
  halfHeight = 2;
  private limitX = 1;
  private limitZ = 1;
  private portrait = false;
  private automatic = false;
  private hand = new Vector3();
  private flick = new Vector3();
  private last = 0;
  private time = 0;
  private energy = 0;

  resize(aspect: number) {
    this.portrait = aspect < .86;
    this.halfHeight = this.portrait ? Math.max(2.38, 1.27 / aspect) : Math.max(1.8, 2.06 / aspect);
    this.limitX = this.halfHeight * aspect - .73;
    this.limitZ = this.halfHeight * .81 - .62;
  }

  reset() {
    this.phase = "rest";
    this.hand.setScalar(0);
    this.flick.setScalar(0);
    this.energy = 0;
  }

  grab(now: number, faces: DiceFaces, automatic = false) {
    if (this.phase !== "rest") return;
    this.phase = "held";
    this.last = now;
    this.automatic = automatic;
    this.time = 0;
    this.dice.forEach(({ p, v, q, spin, side }, i) => {
      p.set(side * (this.portrait ? .12 : .76), .13, side * (this.portrait ? .84 : .14));
      v.setScalar(0);
      spin.setScalar(0);
      q.setFromUnitVectors(faceNormals[faces[i] - 1], up).premultiply(turn.setFromAxisAngle(up, side * .18));
      this.dice[i].impact = 0;
    });
  }

  drag(now: number, dx: number, dy: number, vx: number, vy: number) {
    if (this.phase !== "held") return;
    this.advance(now);
    // The grip starts near the bottom of a phone. Give it room to reverse,
    // even after a long swipe has reached the edge of the virtual tray.
    this.hand.set(Math.tanh(dx / 125), 0, Math.tanh(dy / 145));
    const x = Math.tanh(vx * .78), z = Math.tanh(vy * .78);
    this.flick.set(.38 * this.flick.x + .62 * x, 0, .38 * this.flick.z + .62 * z);
    this.energy = Math.min(1, Math.max(this.energy, Math.hypot(x, z)));
  }

  release(now: number) {
    if (this.phase !== "held") return;
    this.advance(now);
    this.phase = "free";
    this.time = 0;
    const strength = this.automatic ? .83 : this.energy;
    for (const { side, v, spin } of this.dice) {
      v.x = v.x * .48 + this.flick.x * 4.5 + side * .45;
      v.z = v.z * .48 + this.flick.z * 4.5 + (this.automatic ? -1.8 : -.35);
      v.y = 1.9 + strength * 3.15 + side * .43;
      const push = this.automatic ? 12 : 3.2;
      spin.x += v.z * 2.1 + side * push;
      spin.z -= v.x * 2.1 + side * push * .53;
      spin.y += side * (3 + strength * 4);
      spin.clampLength(0, 32);
    }
  }

  // The server receipt never starts a second toss. Integrate the existing
  // angular velocity to rest, then take the shortest correction that places
  // the requested face on top. Its heading on the table is left unconstrained.
  resolve(now: number, faces: DiceFaces) {
    if (this.phase === "held") this.release(now);
    if (this.phase !== "free") return;
    this.advance(now);
    this.phase = "landing";
    this.dice.forEach((die, i) => {
      const { q, start, spin, correction } = die;
      die.duration = Math.max(.36, .69 + .22 * Math.min(1, spin.length() / 22) - this.time);
      start.copy(q);
      const end = q.clone();
      rotate(end, spin, die.duration / 3);
      const normal = axis.copy(faceNormals[faces[i] - 1]).applyQuaternion(end);
      correction.setFromUnitVectors(normal, up);
    });
    this.time = 0;
  }

  advance(now: number) {
    if (this.phase === "rest" || now <= this.last) return;
    // Substep contacts independently of frame rate. A backgrounded page is
    // reset by the caller, so never replay seconds of missed collisions.
    let remaining = Math.min(1.2, (now - this.last) / 1000);
    this.last = now;
    while (remaining > 0) {
      const dt = Math.min(1 / 120, remaining);
      this.time += dt;
      if (this.phase === "held") this.follow(dt);
      else this.fly(dt);
      this.collide();
      remaining -= dt;
    }
  }

  private follow(dt: number) {
    const t = this.time;
    if (this.automatic) {
      this.flick.set(Math.cos(17 * t) * .69, 0, Math.sin(22 * t) * .78);
      this.energy = .8;
    }
    const { x, z } = this.flick;
    for (const { side, p, v, spin, q } of this.dice) {
      // Damped grip with a little play between the fingers and each die.
      const tx = side * (this.portrait ? .12 : .75) + this.hand.x * Math.min(.66, this.limitX * .52) + .43 * x;
      const tz = side * (this.portrait ? .81 : .11) + this.hand.z * Math.min(.65, this.limitZ * .53) + .43 * z;
      const ty = .2 + .035 * Math.sin(4 * t + side) + this.energy * (.36 + side * .2 * Math.sin(21 * t));
      const spring = side === 1 ? 36 : 42;
      axis.set(tx, ty, tz).sub(p).multiplyScalar(spring * spring);
      v.addScaledVector(axis, dt).multiplyScalar(Math.exp(-dt * spring * 1.38));
      p.addScaledVector(v, dt);
      axis.set(19 * z + 5 * side * this.energy, side * (8 * x - 6 * z), -19 * x + 4 * side * this.energy);
      spin.lerp(axis, 1 - Math.exp(-dt * 24));
      rotate(q, spin, dt);
    }
    this.flick.multiplyScalar(Math.exp(-dt * 8));
    this.energy *= Math.exp(-dt * 4.8);
  }

  private fly(dt: number) {
    for (const die of this.dice) {
      const { p, v, spin, q, duration } = die;
      v.y -= 25 * dt;
      p.addScaledVector(v, dt);
      if (p.y <= 0) {
        p.y = 0;
        if (v.y < -.88) die.impact = Math.max(die.impact, Math.min(1, -v.y / 6));
        v.y = v.y < -1.2 ? -v.y * .38 : 0;
        v.x *= .66;
        v.z *= .66;
      }
      const drag = Math.exp(-dt * 1.95);
      v.x *= drag;
      v.z *= drag;
      if (this.phase === "free") {
        // Keep tumbling while awaiting the network, without another lift.
        rotate(q, spin, dt);
        if (spin.lengthSq() > 32) spin.multiplyScalar(Math.exp(-dt * 2));
      } else {
        const t = Math.min(1, this.time / duration);
        q.copy(die.start);
        rotate(q, spin, duration * (1 - (1 - t) ** 3) / 3);
        q.premultiply(turn.identity().slerp(die.correction, t * t * (3 - 2 * t)));
      }
    }
  }

  private collide() {
    const [a, b] = this.dice;
    const normal = axis.subVectors(b.p, a.p);
    // Rounded corners allow the dice to brush while tumbling.
    normal.y = 0;
    const distance = normal.length();
    if (distance < 1.29 && distance > 0) {
      normal.divideScalar(distance);
      const overlap = (1.29 - distance) * .5;
      a.p.addScaledVector(normal, -overlap);
      b.p.addScaledVector(normal, overlap);
      const speed = normal.dot(a.v) - normal.dot(b.v);
      if (speed > 0) {
        a.v.addScaledVector(normal, -.8 * speed);
        b.v.addScaledVector(normal, .8 * speed);
        if (speed > 1.2) a.impact = Math.max(a.impact, Math.min(1, speed * .18));
      }
    }
    for (const die of this.dice) {
      for (const key of ["x", "z"] as const) {
        const limit = key === "x" ? this.limitX : this.limitZ;
        if (Math.abs(die.p[key]) <= limit) continue;
        die.p[key] = Math.sign(die.p[key]) * limit;
        if (die.v[key] * die.p[key] <= 0) continue;
        const speed = Math.abs(die.v[key]);
        if (speed > 1.5) die.impact = Math.max(die.impact, Math.min(1, speed * .17));
        die.v[key] *= -.58;
      }
    }
  }
}
