/** Collision geometry for the 3D viewport only. Lengths are metres. */
export type CollisionVec3 = [number, number, number];

export interface CollisionBox {
  center: CollisionVec3;
  axes: [CollisionVec3, CollisionVec3, CollisionVec3];
  half: CollisionVec3;
  min: CollisionVec3;
  max: CollisionVec3;
}

const dot = (a: CollisionVec3, b: CollisionVec3) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a: CollisionVec3, b: CollisionVec3): CollisionVec3 =>
  [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const length = (a: CollisionVec3) => Math.hypot(...a);
const mul = (a: CollisionVec3, s: number): CollisionVec3 => [a[0]*s, a[1]*s, a[2]*s];
const sub = (a: CollisionVec3, b: CollisionVec3): CollisionVec3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];

/** World matrix uses Three.js column-major layout. Supports rotations and scale. */
export function worldCollisionBox(
  matrix: ArrayLike<number>, center: CollisionVec3, half: CollisionVec3,
): CollisionBox {
  const cols: [CollisionVec3, CollisionVec3, CollisionVec3] = [
    [matrix[0],matrix[1],matrix[2]], [matrix[4],matrix[5],matrix[6]], [matrix[8],matrix[9],matrix[10]],
  ];
  const scales = cols.map(length);
  const axes = cols.map((axis, i) => mul(axis, 1 / Math.max(scales[i], 1e-12))) as CollisionBox['axes'];
  const wh: CollisionVec3 = [half[0]*scales[0],half[1]*scales[1],half[2]*scales[2]];
  const c: CollisionVec3 = [
    matrix[12]+cols[0][0]*center[0]+cols[1][0]*center[1]+cols[2][0]*center[2],
    matrix[13]+cols[0][1]*center[0]+cols[1][1]*center[1]+cols[2][1]*center[2],
    matrix[14]+cols[0][2]*center[0]+cols[1][2]*center[1]+cols[2][2]*center[2],
  ];
  const e: CollisionVec3 = [0,0,0];
  for (let i=0;i<3;i++) e[i] = Math.abs(axes[0][i])*wh[0]+Math.abs(axes[1][i])*wh[1]+Math.abs(axes[2][i])*wh[2];
  return {center:c, axes, half:wh, min:sub(c,e), max:[c[0]+e[0],c[1]+e[1],c[2]+e[2]]};
}

/** Full 3D separating-axis test, not a world AABB test. Touching is allowed. */
export function collisionDepth(a: CollisionBox, b: CollisionBox): number {
  for (let k=0;k<3;k++) if (a.max[k] <= b.min[k] || b.max[k] <= a.min[k]) return 0;
  const delta = sub(b.center,a.center);
  let least = Infinity;
  const overlap = (axis: CollisionVec3): boolean => {
    const n = length(axis);
    if (n < 1e-7) return true; // parallel axes have no useful cross product
    const u = mul(axis,1/n);
    const ra = a.half[0]*Math.abs(dot(a.axes[0],u)) + a.half[1]*Math.abs(dot(a.axes[1],u)) + a.half[2]*Math.abs(dot(a.axes[2],u));
    const rb = b.half[0]*Math.abs(dot(b.axes[0],u)) + b.half[1]*Math.abs(dot(b.axes[1],u)) + b.half[2]*Math.abs(dot(b.axes[2],u));
    const d = ra+rb-Math.abs(dot(delta,u));
    if (d <= 0) return false;
    least = Math.min(least,d);
    return true;
  };
  for (const axis of a.axes) if (!overlap(axis)) return 0;
  for (const axis of b.axes) if (!overlap(axis)) return 0;
  for (const x of a.axes) for (const y of b.axes) if (!overlap(cross(x,y))) return 0;
  return Number.isFinite(least) ? least : 0;
}

/**
 * Sweep in small increments, then bisect the first unsafe interval. Checking
 * only the final hinge angle would allow a door to tunnel through a neighbour.
 */
export function safeTravelFraction(pathBoundM: number, isSafe: (t: number) => boolean): number {
  if (!Number.isFinite(pathBoundM)) return 0;
  const steps = Math.max(1, Math.ceil(Math.abs(pathBoundM) / 0.0015));
  let previous = 0;
  for (let step=1;step<=steps;step++) {
    const next = step/steps;
    if (!isSafe(next)) {
      let lo = previous, hi = next;
      for (let i=0;i<10;i++) {
        const mid=(lo+hi)/2;
        if (isSafe(mid)) lo=mid; else hi=mid;
      }
      return lo;
    }
    previous=next;
  }
  return 1;
}

export function nearSweep(start: CollisionBox, end: CollisionBox, obstacle: CollisionBox, travelM: number): boolean {
  for (let k=0;k<3;k++) {
    if (Math.max(start.max[k],end.max[k])+travelM < obstacle.min[k] ||
        Math.min(start.min[k],end.min[k])-travelM > obstacle.max[k]) return false;
  }
  return true;
}


/**
 * Visual concealed-hinge edge relief. The face corner of a finite-thickness
 * board sweeps toward the neighbouring unit as it rotates. Move the hinge
 * inward (or downward for a lift flap) by the projected front-face extent.
 * This is a viewport kinematic approximation, not drilling/machining data.
 * A positive half-millimetre allowance avoids numerical grazing at contact.
 */
export function hingeEdgeRelief(theta: number, frontExtentM: number): number {
  if (!Number.isFinite(theta) || !Number.isFinite(frontExtentM) || frontExtentM <= 0) return 0;
  return (frontExtentM + 0.0005) * Math.sin(Math.max(0, Math.min(Math.PI, theta)));
}

/** Drawers retract before doors close; doors open before pull-outs extend. */
export function frontMotionPriority(isDrawer: boolean, targetOpen: number): number {
  return targetOpen === 0 ? (isDrawer ? 0 : 1) : (isDrawer ? 3 : 2);
}
