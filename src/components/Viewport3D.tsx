import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDownUp,
  Camera,
  DoorOpen,
  Eye,
  Layers,
  Maximize2,
  Minimize2,
  Monitor,
  Smartphone,
  Square,
  Sun,
  Video,
} from 'lucide-react';
import {
  computeCabinetBayLayout,
  generateCabinetPanels,
  getCabinetTotalFootprint,
  getEffectiveHangingRailWorldY,
  getIslandBoxZSpan,
} from '../engine/geometry';
import { getBackSettings } from '../engine/backPanel';
import { worldCollisionBox, collisionDepth, safeTravelFraction, nearSweep,
  hingeEdgeRelief, frontMotionPriority,
  type CollisionBox, type CollisionVec3 } from '../engine/doorCollision';
import { resolvePhysicalEdges } from '../engine/edgeBanding';
import {
  buildColorLookupMap,
  MASONITE_BACK_MESH_HEX,
  MASONITE_STANDARD_COLOR_HEX,
  MASONITE_WHITE_FACE_HEX,
} from '../data/pgBisonColors';
import { getHandleColorOption } from '../data/wallPaintColors';
import {
  getUploadedBoardTexture,
  boardGrainUV,
  boardPanelGrainAxis,
  dominantAxis,
  stableBoardPhase,
  type BoardGrainScale,
  type BoardTextureSize,
  type GrainVec3,
} from '../data/extraBoardTextures';
import { createWorktopTexture, getWorktopPattern } from '../data/worktopColors';
import {
  isCabinetFloorStandingForPlinth,
  resolveEffectiveHandleSpecs,
  resolvePlinthSpec,
} from '../engine/hardwareEngine';
import {
  CabinetSpec,
  ComponentOrientation,
  EdgeSpec,
  GeneratedPanel,
  HandleColor,
  HingeHardwareType,
  LightingPreset,
  MelamineColor,
  RoomRun,
  RunnerHardwareType,
  SheetSettings,
  VerticalFaceAxis,
  ViewportVisibility,
} from '../types';

interface Viewport3DProps {
  run: RoomRun;
  colors: MelamineColor[];
  sheetSettings?: SheetSettings;
  selectedCabinetId: string | null;
  onSelectCabinet: (id: string | null) => void;
  presentationMode: boolean;
  onTogglePresentation: () => void;
  theme: 'light' | 'dark';
}

const HINGE_HW_NAMES: Record<HingeHardwareType, string> = {
  soft_close_110: 'Soft-Close 110° Hinge',
  standard_110: 'Standard 110° Hinge',
  corner_165: 'Wide-Angle 165° Scissor Hinge',
  push_tip_on: 'Tip-On Push-to-Open Hinge',
  gas_lift_top: 'Gas Lifter Stay (Top-Lift Flap)',
};

const RUNNER_HW_NAMES: Record<RunnerHardwareType, string> = {
  soft_close_undermount: 'Soft-Close Undermount Runner',
  ball_bearing_full: 'Ball-Bearing Full Extension',
  standard_roller: 'Standard White Roller Runner',
};

interface AnimatedPartEntry {
  key: string;
  role:
    | 'door_left'
    | 'door_right'
    | 'door_top_lift'
    | 'drawer'
    | 'top_door_left'
    | 'top_door_right'
    | 'corner_door_z'
    | 'corner_door_x';
  cabinetId: string;
  label: string;
  hingeType: HingeHardwareType;
  runnerType: RunnerHardwareType;
  cornerDoorOrder?: 'lead' | 'second';
  group: THREE.Group;
  motionGroup: THREE.Group;
  targetOpen: number;
  currentOpen: number;
  pressPhase: number;
  bouncePhase: number;
  baseZ: number;
  rotSign: number;
  hingeSign: number;
  outX: number;
  outZ: number;
  sideX: number;
  sideZ: number;
  maxAngleRad: number;
  maxThrowZ: number;
  maxClearX: number;
  // Actual slab face extent from the hinge pivot, including laminated thickness.
  hingeFrontExtentM?: number;
  drawerTravelM: number;
  hingeLinks?: THREE.Mesh[];
  runnerMidCarrier?: THREE.Group;
  collisionProxies?: CollisionProxy[];
  collisionRadiusM?: number;
  collisionBlocked?: boolean;
}

function applyDoorTransform(anim: AnimatedPartEntry, pressDepthM: number, reboundAngleRad: number) {
  const theta = Math.max(0, anim.currentOpen * anim.maxAngleRad + reboundAngleRad);
  if (anim.role === 'door_top_lift') {
    anim.motionGroup.rotation.set(-theta, 0, 0);
    const liftSin = Math.sin(Math.min(theta, Math.PI * 0.92));
    // The top edge must clear the header rather than sweep into it.
    const relief = hingeEdgeRelief(theta, anim.hingeFrontExtentM ?? 0);
    anim.motionGroup.position.set(0, -relief, 0.005 * liftSin + pressDepthM);
    return;
  }

  anim.motionGroup.rotation.set(0, anim.rotSign * theta, 0);

  const clampedTheta = Math.min(theta, Math.PI * 0.92);
  const throwOut = anim.maxThrowZ * Math.sin(clampedTheta) + pressDepthM;
  // The previous 2 mm linkage allowance alone was not sufficient for
  // normal 16/18 mm fronts: the rotating outer face hit a neighbouring
  // cupboard almost immediately. Clear that finite-thickness face first.
  const relief = hingeEdgeRelief(theta, anim.hingeFrontExtentM ?? 0);
  const clearSide = -anim.hingeSign *
    (anim.maxClearX * (1 - Math.cos(Math.min(theta, Math.PI))) + relief);
  anim.motionGroup.position.set(
    anim.outX * throwOut + anim.sideX * clearSide,
    0,
    anim.outZ * throwOut + anim.sideZ * clearSide,
  );

  if (anim.hingeLinks) {
    const midAngle = anim.rotSign * theta * 0.5;
    for (let i = 0; i < anim.hingeLinks.length; i++) {
      anim.hingeLinks[i].rotation.y = midAngle;
    }
  }
}

function stepDoorHardwareAnimation(anim: AnimatedPartEntry, dt: number): boolean {
  const target = anim.targetOpen;
  let pressDepthM = 0;
  let reboundAngleRad = 0;
  let active = false;

  if (anim.hingeType === 'push_tip_on') {
    if (target === 1 && anim.currentOpen < 0.04 && anim.pressPhase === 0) {
      anim.pressPhase = 0.001;
    }
    if (anim.pressPhase > 0 && anim.pressPhase < 1) {
      anim.pressPhase = Math.min(1, anim.pressPhase + dt / 0.16);
      pressDepthM = -0.0028 * Math.sin(anim.pressPhase * Math.PI);
      if (anim.pressPhase >= 1) {
        anim.currentOpen = Math.max(anim.currentOpen, 0.18); // Tip-On plunger pops door out ~19 deg
      }
      applyDoorTransform(anim, pressDepthM, 0);
      return true;
    }

    if (Math.abs(anim.currentOpen - target) > 0.002) {
      if (target === 1) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 7.6, dt);
      } else {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, 8.8, dt);
        if (anim.currentOpen < 0.08) {
          pressDepthM = -0.0016 * Math.sin((1 - anim.currentOpen / 0.08) * Math.PI);
        }
      }
      active = true;
    } else {
      anim.currentOpen = target;
      if (target === 0) anim.pressPhase = 0;
    }
    applyDoorTransform(anim, pressDepthM, 0);
    return active;
  }

  if (anim.hingeType === 'soft_close_110') {
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      if (target === 1) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 7.8, dt);
      } else if (anim.currentOpen > 0.25) {
        // Free closing down to ~27.5 deg damper engage point
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, 8.8, dt);
      } else {
        // Hydraulic soft-close cushion zone (smooth deceleration to flush 0 deg)
        const rate = Math.max(0.11, anim.currentOpen * 3.1);
        anim.currentOpen = Math.max(0, anim.currentOpen - rate * dt);
      }
      active = true;
    } else {
      anim.currentOpen = target;
    }
    applyDoorTransform(anim, 0, 0);
    return active;
  }

  if (anim.role === 'door_top_lift' || anim.hingeType === 'gas_lift_top') {
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      if (target === 1) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 5.8, dt);
      } else if (anim.currentOpen > 0.22) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, 7.2, dt);
      } else {
        const rate = Math.max(0.1, anim.currentOpen * 2.8);
        anim.currentOpen = Math.max(0, anim.currentOpen - rate * dt);
      }
      active = true;
    } else {
      anim.currentOpen = target;
    }
    applyDoorTransform(anim, 0, 0);
    return active;
  }

  if (anim.hingeType === 'corner_165') {
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      if (target === 1) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 6.4, dt);
      } else if (anim.currentOpen > 0.16) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, 7.2, dt);
      } else {
        const rate = Math.max(0.12, anim.currentOpen * 3.0);
        anim.currentOpen = Math.max(0, anim.currentOpen - rate * dt);
      }
      active = true;
    } else {
      anim.currentOpen = target;
    }
    applyDoorTransform(anim, 0, 0);
    return active;
  }

  // standard_110: sprung cam pull-in + tiny latch rebound on close
  if (Math.abs(anim.currentOpen - target) > 0.002) {
    if (target === 1) {
      anim.bouncePhase = 0;
      anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 9.6, dt);
    } else {
      const springSpeed = anim.currentOpen < 0.22 ? 13.5 : 9.4;
      anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, springSpeed, dt);
      if (anim.currentOpen <= 0.005) {
        anim.currentOpen = 0;
        anim.bouncePhase = 0.001;
      }
    }
    active = true;
  } else {
    anim.currentOpen = target;
  }

  if (anim.bouncePhase > 0 && target === 0) {
    anim.bouncePhase += dt;
    if (anim.bouncePhase < 0.16) {
      reboundAngleRad =
        0.022 *
        Math.exp(-anim.bouncePhase * 20) *
        Math.abs(Math.sin(anim.bouncePhase * 40));
      active = true;
    } else {
      anim.bouncePhase = 0;
    }
  }

  applyDoorTransform(anim, 0, reboundAngleRad);
  return active;
}

function stepDrawerHardwareAnimation(anim: AnimatedPartEntry, dt: number): boolean {
  const target = anim.targetOpen;
  let dropY = 0;
  let stopBump = 0;
  let active = false;

  if (anim.runnerType === 'soft_close_undermount') {
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      if (target === 1) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 1, 7.6, dt);
      } else if (anim.currentOpen > 0.24) {
        anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, 0, 9.0, dt);
      } else {
        // Concealed hydraulic undermount cushion zone in last ~24% of travel
        const rate = Math.max(0.09, anim.currentOpen * 2.85);
        anim.currentOpen = Math.max(0, anim.currentOpen - rate * dt);
      }
      active = true;
    } else {
      anim.currentOpen = target;
    }
  } else if (anim.runnerType === 'ball_bearing_full') {
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      const dampRate = target === 1 ? 9.4 : anim.currentOpen < 0.06 ? 12.5 : 9.6;
      anim.currentOpen = THREE.MathUtils.damp(anim.currentOpen, target, dampRate, dt);
      active = true;
    } else {
      anim.currentOpen = target;
    }
  } else {
    // standard_roller: partial ~74% extension + wheel drop-in detent when closing
    if (Math.abs(anim.currentOpen - target) > 0.002) {
      anim.currentOpen = THREE.MathUtils.damp(
        anim.currentOpen,
        target,
        target === 1 ? 11.0 : 12.2,
        dt,
      );
      if (target === 1 && anim.currentOpen >= 0.992) {
        anim.currentOpen = 1;
        anim.bouncePhase = 0.001;
      } else if (target === 0) {
        anim.bouncePhase = 0;
      }
      active = true;
    } else {
      anim.currentOpen = target;
    }

    if (anim.bouncePhase > 0 && target === 1) {
      anim.bouncePhase += dt;
      if (anim.bouncePhase < 0.14) {
        stopBump =
          -0.005 *
          Math.exp(-anim.bouncePhase * 22) *
          Math.abs(Math.sin(anim.bouncePhase * 42));
        active = true;
      } else {
        anim.bouncePhase = 0;
      }
    }

    if (anim.currentOpen < 0.06) {
      dropY = -0.0018 * (1 - anim.currentOpen / 0.06);
    }
  }

  const travel = Math.max(0, anim.currentOpen * anim.drawerTravelM + stopBump);
  anim.motionGroup.position.set(0, dropY, travel);
  if (anim.runnerMidCarrier) {
    anim.runnerMidCarrier.position.z = travel * 0.5;
  }
  return active;
}

interface CollisionProxy {
  object: THREE.Object3D;
  center: CollisionVec3;
  half: CollisionVec3;
  cabinetId: string;
  /** Own-cabinet fills/worktops/fixed fronts are obstacles; the normal hinge mounting carcass is not. */
  ownBlocking: boolean;
}

interface CollisionObstacle {
  box: CollisionBox;
  cabinetId: string;
  ownBlocking: boolean;
}

function collisionProxy(object: THREE.Object3D, cabinetId: string, center: CollisionVec3,
  size: CollisionVec3, ownBlocking = false): CollisionProxy {
  return { object, cabinetId, center, half: [size[0]/2, size[1]/2, size[2]/2], ownBlocking };
}

function meshCollisionProxy(object: THREE.Mesh, cabinetId: string, ownBlocking = false): CollisionProxy | null {
  if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
  const bounds = object.geometry.boundingBox;
  if (!bounds || bounds.isEmpty()) return null;
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  return collisionProxy(object, cabinetId, [center.x,center.y,center.z], [size.x,size.y,size.z], ownBlocking);
}

function proxyWorldBox(proxy: CollisionProxy): CollisionBox {
  proxy.object.updateWorldMatrix(true, false);
  return worldCollisionBox(proxy.object.matrixWorld.elements, proxy.center, proxy.half);
}

/** Get actual physical front and handle bounds rather than a cabinet-wide swinging AABB. */
function addMeshCollisionProxies(root: THREE.Object3D, cabinetId: string, dest: CollisionProxy[]) {
  root.traverse(child => {
    if (!(child as THREE.Mesh).isMesh) return;
    const proxy = meshCollisionProxy(child as THREE.Mesh, cabinetId);
    if (proxy) dest.push(proxy);
  });
}

// Capture fixed panel geometry even when x-ray makes it transparent.
// L-shaped top/bottom/shelves use their two genuine legs, not the whole enclosing rectangle.
function addFixedPanelProxies(p: GeneratedPanel, cabGroup: THREE.Group,
  cabinetId: string, dest: CollisionProxy[]) {
  if (p.animRole || p.category === 'hardware_visual' || p.doorAngleY !== undefined) return;
  const ownBlocking = p.category === 'worktop' || p.category === 'filler' ||
    p.category === 'door' || p.partKey.startsWith('exposed_gable');
  const addBox = (x: number, z: number, w: number, d: number) => {
    if (w <= 0 || d <= 0 || p.h <= 0) return;
    dest.push(collisionProxy(cabGroup,cabinetId,
      [(p.x+x+w/2)*MM,(p.y+p.h/2)*MM,(p.z+z+d/2)*MM],
      [w*MM,p.h*MM,d*MM],ownBlocking));
  };
  if (p.lShape) {
    const wing = Math.min(p.lShape.totalW,p.lShape.wingWidth ?? p.lShape.wingDepth);
    addBox(0,0,p.lShape.totalW,p.lShape.wingDepth);
    addBox(0,p.lShape.wingDepth,wing,p.lShape.totalD-p.lShape.wingDepth);
  } else if (p.polygonShape && p.polygonShape.length >= 3) {
    // Narrow conservative strips of the actual X/Z polygon; avoids blocking the
    // entire empty rectangular corner. Works with the existing convex angled panels.
    const pts = p.polygonShape;
    const minX = Math.min(...pts.map(v=>v[0])), maxX = Math.max(...pts.map(v=>v[0]));
    const steps = Math.max(1,Math.ceil((maxX-minX)/25));
    for (let i=0;i<steps;i++) {
      const lo=minX+(maxX-minX)*i/steps, hi=minX+(maxX-minX)*(i+1)/steps;
      const zs: number[]=[];
      for (let j=0;j<pts.length;j++) {
        const [x,z]=pts[j], [nx,nz]=pts[(j+1)%pts.length];
        if (x>=lo && x<=hi) zs.push(z);
        if (x!==nx) for (const limit of [lo,hi]) {
          const t=(limit-x)/(nx-x);
          if (t>=0 && t<=1) zs.push(z+(nz-z)*t);
        }
      }
      if (zs.length>1) addBox(lo,Math.min(...zs),hi-lo,Math.max(...zs)-Math.min(...zs));
    }
  } else {
    addBox(0,0,p.w,p.d);
  }
}

/** Check each incremental movement against the static cabinet and current moving fronts. */
function stepWithFrontCollisions(
  anim: AnimatedPartEntry, dt: number, obstacles: CollisionBox[],
): { active: boolean; blocked: boolean } {
  const proxies = anim.collisionProxies ?? [];
  const step = anim.role === 'drawer' ? stepDrawerHardwareAnimation : stepDoorHardwareAnimation;
  if (!proxies.length || !obstacles.length) return {active:step(anim,dt),blocked:false};

  const startOpen=anim.currentOpen;
  const startPress=anim.pressPhase, startBounce=anim.bouncePhase;
  const startPos=anim.motionGroup.position.clone();
  const startQuat=anim.motionGroup.quaternion.clone();
  const startBoxes=proxies.map(proxyWorldBox);

  const active=step(anim,dt);
  const endOpen=anim.currentOpen;
  const endPos=anim.motionGroup.position.clone();
  const endQuat=anim.motionGroup.quaternion.clone();
  const endEuler=anim.motionGroup.rotation.clone();
  const angularTravel = startQuat.angleTo(endQuat);
  const frontExtent = anim.hingeFrontExtentM ?? 0;
  const pathBound=startPos.distanceTo(endPos) +
    angularTravel*((anim.collisionRadiusM ?? 2.5) + frontExtent + 0.0005);
  if (pathBound < 1e-8) return {active,blocked:false};
  const endBoxes=proxies.map(proxyWorldBox);

  const nearby = obstacles.filter(o=>startBoxes.some((s,i)=>nearSweep(s,endBoxes[i],o,pathBound)));
  if (!nearby.length) return {active,blocked:false};
  // Existing designs can contain touching or slightly intersecting geometry at
  // rest. Permit an escape, never increase pre-existing penetration.
  // Allow sub-millimetre contact tolerance for simplified hardware
  // and board collision proxies without disabling collision protection.
  const contactToleranceM = 0.0005;
  const baseline=startBoxes.map(s=>nearby.map(o=>
    Math.max(contactToleranceM,collisionDepth(s,o))
  ));
  const identity = new THREE.Quaternion();
  const theta0 = startQuat.angleTo(identity);
  const theta1 = endQuat.angleTo(identity);
  const relief0 = hingeEdgeRelief(theta0, frontExtent);
  const relief1 = hingeEdgeRelief(theta1, frontExtent);
  const setPose=(t:number)=>{
    anim.motionGroup.position.lerpVectors(startPos,endPos,t);
    anim.motionGroup.quaternion.slerpQuaternions(startQuat,endQuat,t);
    // Preserve the curved clearance path at intermediate sweep samples,
    // not merely its linear chord between render frames.
    const extra = hingeEdgeRelief(THREE.MathUtils.lerp(theta0,theta1,t),frontExtent) -
      THREE.MathUtils.lerp(relief0,relief1,t);
    if (anim.role === 'door_top_lift') {
      anim.motionGroup.position.y -= extra;
    } else if (anim.role !== 'drawer') {
      anim.motionGroup.position.x -= anim.hingeSign * anim.sideX * extra;
      anim.motionGroup.position.z -= anim.hingeSign * anim.sideZ * extra;
    }
  };
  const safe=safeTravelFraction(pathBound,t=>{
    setPose(t);
    for (let i=0;i<proxies.length;i++) {
      const shape=proxyWorldBox(proxies[i]);
      for (let j=0;j<nearby.length;j++) {
        if (collisionDepth(shape,nearby[j]) > baseline[i][j]+1e-8) return false;
      }
    }
    return true;
  });
  setPose(safe);
  if (safe>=1) {
    anim.motionGroup.rotation.copy(endEuler);
    return {active,blocked:false};
  }

  // Retain requested open/close state: another door moving out of the way
  // automatically permits travel to continue. No busy RAF loop at a hard stop.
  anim.currentOpen=THREE.MathUtils.lerp(startOpen,endOpen,safe);
  anim.pressPhase=startPress;
  anim.bouncePhase=startBounce;
  if (anim.hingeLinks) {
    for (const link of anim.hingeLinks) link.rotation.y=anim.rotSign*anim.currentOpen*anim.maxAngleRad*0.5;
  }
  if (anim.runnerMidCarrier) anim.runnerMidCarrier.position.z=anim.motionGroup.position.z*0.5;
  return {active:false,blocked:true};
}

function hasRequestedFrontMotion(anim: AnimatedPartEntry): boolean {
  return anim.currentOpen !== anim.targetOpen ||
    (anim.pressPhase>0 && anim.pressPhase<1) || anim.bouncePhase>0;
}

function stepCollisionAwareFronts(
  parts: AnimatedPartEntry[], fixed: CollisionProxy[], dt: number, openAll: boolean,
): {active: boolean; stopped: AnimatedPartEntry[]} {
  if (!parts.some(hasRequestedFrontMotion)) return {active:false,stopped:[]};
  const fixedWorld: CollisionObstacle[] = fixed.map(p=>({
    box:proxyWorldBox(p),cabinetId:p.cabinetId,ownBlocking:p.ownBlocking,
  }));
  const world = new Map(parts.map(p=>[p.key,(p.collisionProxies ?? []).map(proxyWorldBox)]));
  // Close first, then let already-opening fronts proceed. When two corner leaves
  // close together, the inner leaf moves before the handle leaf.
  const ordered = [...parts].sort((a,b)=>{
    const priority = frontMotionPriority(a.role==='drawer',a.targetOpen) -
      frontMotionPriority(b.role==='drawer',b.targetOpen);
    if (priority) return priority;
    if (a.cabinetId===b.cabinetId && a.targetOpen===0 &&
        a.cornerDoorOrder && b.cornerDoorOrder && a.cornerDoorOrder!==b.cornerDoorOrder) {
      return a.cornerDoorOrder==='second' ? -1 : 1;
    }
    if (a.targetOpen===1 && b.targetOpen===1 && a.cabinetId===b.cabinetId &&
        a.cornerDoorOrder && b.cornerDoorOrder && a.cornerDoorOrder!==b.cornerDoorOrder) {
      return a.cornerDoorOrder==='lead' ? -1 : 1;
    }
    // Doors receive priority while opening.
    // Drawers receive priority while closing.
    if (a.role !== b.role) {
      if (a.role === 'drawer' || b.role === 'drawer') {
        const drawerFirst = a.targetOpen === 0 && b.targetOpen === 0;
        if (a.role === 'drawer') return drawerFirst ? -1 : 1;
        if (b.role === 'drawer') return drawerFirst ? 1 : -1;
      }
    }
    return b.currentOpen-a.currentOpen;
  });
  let active=false;
  let openingDoorsActive=false;
  let closingDrawersActive=false;
  const closeAll = parts.every(p=>p.targetOpen===0);
  const stopped: AnimatedPartEntry[]=[];
  for (const anim of ordered) {
    if (!hasRequestedFrontMotion(anim)) continue;
    // For bulk opening, let doors establish their full safe swing before
    // drawers extend. Reverse that sequence when closing all. A blocked
    // front never causes an endless wait, because blocked motion is inactive.
    if (openAll && anim.role==='drawer' && anim.targetOpen===1 && openingDoorsActive) continue;
    if (closeAll && anim.role!=='drawer' && anim.targetOpen===0 && closingDrawersActive) continue;
    const obstacles: CollisionBox[]=[];
    if (anim.role!=='drawer') {
      for (const f of fixedWorld) if (f.cabinetId!==anim.cabinetId || f.ownBlocking) obstacles.push(f.box);
    }
    for (const other of parts) {
      if (other.key===anim.key || (anim.role==='drawer' && other.role==='drawer')) continue;
      obstacles.push(...(world.get(other.key) ?? []));
    }
    const result=stepWithFrontCollisions(anim,dt,obstacles);
    if (result.blocked && !anim.collisionBlocked) stopped.push(anim);
    anim.collisionBlocked=result.blocked;
    if (result.active) {
      active=true;
      if (anim.role!=='drawer' && anim.targetOpen===1) openingDoorsActive=true;
      if (anim.role==='drawer' && anim.targetOpen===0) closingDrawersActive=true;
    }
    world.set(anim.key,(anim.collisionProxies ?? []).map(proxyWorldBox));
  }
  return {active,stopped};
}

interface ExplodableEntry {
  mesh: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeDir: THREE.Vector3;
}

// Convert mm to meters for physical Three.js scale
const MM = 0.001;

// Software-WebGL probe per Three.js skill guidelines
const isSoftwareGl = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

function createMelamineTexture(
  hex: string,
  isWoodgrain: boolean,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = hex;
  ctx.fillRect(0, 0, 256, 256);

  if (isWoodgrain) {
    // Rich organic linear woodgrain fibers matching swatch tone
    const base = new THREE.Color(hex);
    const darker = base.clone().multiplyScalar(0.76);
    const lighter = base.clone().lerp(new THREE.Color('#ffffff'), 0.08);

    for (let i = 0; i < 150; i++) {
      const x = (i / 150) * 256 + Math.sin(i * 1.7) * 2;
      ctx.strokeStyle = i % 3 === 0 ? `#${lighter.getHexString()}` : `#${darker.getHexString()}`;
      ctx.globalAlpha = 0.16 + (i % 5) * 0.035;
      ctx.lineWidth = 1 + (i % 3) * 0.7;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(
        x + Math.sin(i) * 5,
        85,
        x - Math.cos(i) * 5,
        170,
        x + Math.sin(i * 0.5) * 3,
        256,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else {
    // Balanced peen/matte micro-texture without bleaching dark solids
    for (let i = 0; i < 240; i++) {
      const px = (i * 73) % 256;
      const py = (i * 137) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.025)' : 'rgba(255,255,255,0.02)';
      ctx.fillRect(px, py, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

// Use real vertex distances and the manufacturing grain axis for every face.
// Unlike stretching one square image over a panel, this keeps pixel density
// constant on small drawers, tall doors, gables and shelves.
function applyPanelGrainMapping(
  geo: THREE.BufferGeometry,
  p: GeneratedPanel,
  texture: BoardTextureSize | undefined,
  scale: BoardGrainScale,
  shape: 'centered' | 'corner' = 'centered',
  localOffset: GrainVec3 = [0, 0, 0],
) {
  if (!texture || p.isTimber || p.isAluminium || p.category === 'worktop' ||
      (p.category === 'back' && p.thickness <= 6)) return;
  const pos = geo.getAttribute('position');
  const normal = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  if (!pos || !normal || !uv || pos.count !== uv.count || pos.count !== normal.count) return;

  const dims: GrainVec3 = [p.w * MM, p.h * MM, p.d * MM];
  const preferredNormal = p.orientation === 'horizontal' ? 1 : p.verticalFaceAxis === 'side' ? 0 : 2;
  const grain = boardPanelGrainAxis(dims, preferredNormal, p.grain, Boolean(p.swapWL));
  const phase = stableBoardPhase(p.cabinetId);
  const origin: GrainVec3 = shape === 'corner'
    ? [p.x * MM, (p.y + p.h) * MM, p.z * MM]
    : [(p.x + p.w / 2) * MM, (p.y + p.h / 2) * MM, (p.z + p.d / 2) * MM];

  for (let i = 0; i < pos.count; i++) {
    // Extruded corner shelves rotate +90 degrees about X after construction.
    // Project that same physical local coordinate system before the mesh moves.
    const point: GrainVec3 = shape === 'corner'
      ? [origin[0] + pos.getX(i), origin[1] - pos.getZ(i), origin[2] + pos.getY(i)]
      : [origin[0] + localOffset[0] + pos.getX(i),
         origin[1] + localOffset[1] + pos.getY(i),
         origin[2] + localOffset[2] + pos.getZ(i)];
    const n: GrainVec3 = shape === 'corner'
      ? [normal.getX(i), -normal.getZ(i), normal.getY(i)]
      : [normal.getX(i), normal.getY(i), normal.getZ(i)];
    const [u, v] = boardGrainUV(texture, point, dominantAxis(n), grain, dims, scale, phase);
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

function createTexturedPanelBox(
  w: number, h: number, d: number, p: GeneratedPanel,
  texture: BoardTextureSize | undefined,
  scale: BoardGrainScale,
  localOffset: GrainVec3 = [0, 0, 0],
) {
  const geo = new THREE.BoxGeometry(w, h, d);
  applyPanelGrainMapping(geo, p, texture, scale, 'centered', localOffset);
  return geo;
}

type PresentationFloor = 'tiles' | 'plain' | 'timber';

function createPresentationFloorTexture(style: 'tiles' | 'timber'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  if (style === 'tiles') {
    ctx.fillStyle = '#f4f5f5';
    ctx.fillRect(0,0,256,256);
    ctx.strokeStyle = '#c1c6c9';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(0.5,0.5,255,255);
  } else {
    // A quiet, repeating timber floor preview, independent of cabinet materials.
    for (let i=0; i<4; i++) {
      ctx.fillStyle = ['#bfa486','#cfb69b','#c6aa8d','#d3b99c'][i];
      ctx.fillRect(i*64,0,64,256);
      ctx.strokeStyle = '#a58d75';
      ctx.lineWidth = 1;
      ctx.strokeRect(i*64+0.5,0.5,63,255);
      for (let j=0;j<17;j++) {
        ctx.strokeStyle = j%3===0 ? 'rgba(255,255,255,0.11)' : 'rgba(80,50,20,0.07)';
        ctx.beginPath();
        const x = i*64+3+j*3.4;
        ctx.moveTo(x,0);
        ctx.bezierCurveTo(x+2,85,x-2,170,x,256);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(style === 'tiles' ? 32/0.6 : 32/0.72, style === 'tiles' ? 32/0.6 : 32/1.2);
  tex.anisotropy = 4;
  return tex;
}

function createMasoniteTexture(
  face: 'brown_front' | 'white_front' | 'brown_mesh',
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  if (face === 'white_front') {
    // White-coated smooth Masonite interior face (for inside wardrobes)
    ctx.fillStyle = MASONITE_WHITE_FACE_HEX;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 320; i++) {
      const px = (i * 83) % 256;
      const py = (i * 151) % 256;
      ctx.fillStyle =
        i % 2 === 0 ? 'rgba(0, 0, 0, 0.025)' : 'rgba(255, 255, 255, 0.04)';
      ctx.fillRect(px, py, 2, 2);
    }
  } else if (face === 'brown_front') {
    // Standard tempered hardboard smooth brown front face
    ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 650; i++) {
      const px = (i * 79) % 256;
      const py = (i * 149) % 256;
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(42, 24, 12, 0.14)' : 'rgba(178, 126, 84, 0.08)';
      ctx.fillRect(px, py, 2 + (i % 3), 1 + (i % 2));
    }
    for (let i = 0; i < 90; i++) {
      const y = (i * 29) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(65, 38, 20, 0.06)' : 'rgba(165, 118, 82, 0.04)';
      ctx.fillRect(0, y, 256, 1);
    }
  } else {
    // Embossed screen/mesh rear face of real-life Masonite hardboard
    ctx.fillStyle = MASONITE_BACK_MESH_HEX;
    ctx.fillRect(0, 0, 256, 256);

    const step = 6;
    ctx.strokeStyle = 'rgba(38, 22, 12, 0.28)';
    ctx.lineWidth = 1;
    for (let i = -256; i < 512; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(i + 256, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }
    for (let y = 0; y < 256; y += step) {
      for (let x = (y % (step * 2) === 0 ? 0 : step / 2); x < 256; x += step) {
        ctx.fillStyle = 'rgba(145, 98, 62, 0.12)';
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  run,
  colors,
  sheetSettings,
  selectedCabinetId,
  onSelectCabinet,
  presentationMode,
  onTogglePresentation,
  theme,
}) => {
  const stageOuterRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [exploded, setExploded] = useState(false);
  const [xray, setXray] = useState(false);
  const [inspectInside, setInspectInside] = useState(false);
  const [showRoomWalls, setShowRoomWalls] = useState(true);
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>('studio');
  const [presentationFloor, setPresentationFloor] = useState<PresentationFloor>('tiles');
  const [grainScale, setGrainScale] = useState<BoardGrainScale>(() => {
    try {
      const saved = window.localStorage.getItem('cabinetora:board-grain-scale');
      if (saved === 'fine' || saved === 'natural' || saved === 'large') return saved;
    } catch { /* optional visual preference only */ }
    return 'natural';
  });
  const cycleGrainScale = () => {
    const next = grainScale === 'natural' ? 'fine' : grainScale === 'fine' ? 'large' : 'natural';
    setGrainScale(next);
    try { window.localStorage.setItem('cabinetora:board-grain-scale', next); } catch { /* optional */ }
  };
  const [allOpen, setAllOpen] = useState(false);
  const [underneathView, setUnderneathView] = useState(false);
  const [presentationHint, setPresentationHint] = useState<string | null>(null);
  const [captureAspect, setCaptureAspect] = useState<'16:9' | '9:16'>(() =>
    typeof window !== 'undefined' && window.innerHeight > window.innerWidth ? '9:16' : '16:9',
  );
  const [stageBounds, setStageBounds] = useState<{ w: number; h: number } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [visibility, setVisibility] = useState<ViewportVisibility>({
    plinthBox: true,
    kickplate: true,
    cleats: true,
    handles: true,
    hinges: true,
    drawersRunners: true,
  });
  const hintTimerRef = useRef<number | null>(null);

  // Refs synced into Three.js loop without tearing down renderer
  const explodedTargetRef = useRef(0);
  const explodedCurrentRef = useRef(0);
  const xrayRef = useRef(false);
  const presentationRef = useRef(presentationMode);
  const captureAspectRef = useRef<'16:9' | '9:16'>(captureAspect);
  const isRecordingRef = useRef(false);
  const onSelectRef = useRef(onSelectCabinet);
  const animatedPartsRef = useRef<AnimatedPartEntry[]>([]);
  const fixedCollisionRef = useRef<CollisionProxy[]>([]);
  const allOpenRef = useRef(false);
  const inspectInsideRef = useRef(false);
  const collisionHintTimeRef = useRef(-Infinity);
  const explodablesRef = useRef<ExplodableEntry[]>([]);
  const requestRenderRef = useRef<() => void>(() => {});
  const takeScreenshotRef = useRef<(aspect: '16:9' | '9:16') => void>(() => {});
  const startRecordingRef = useRef<(aspect: '16:9' | '9:16') => void>(() => {});
  const stopRecordingRef = useRef<() => void>(() => {});
  const recenterCameraRef = useRef<() => void>(() => {});
  const toggleUnderneathCameraRef = useRef<(toUnder: boolean) => void>(() => {});
  const syncExplodeCameraRef = useRef<(isExploding: boolean) => void>(() => {});
  const camPosGoalRef = useRef<THREE.Vector3 | null>(null);
  const camTargetGoalRef = useRef<THREE.Vector3 | null>(null);
  const preExplodeCamRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const userMovedWhileExplodedRef = useRef(false);
  const prevExplodedRef = useRef(false);

  const recordingSessionRef = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    recCanvas: HTMLCanvasElement;
    recCtx: CanvasRenderingContext2D;
    renderW: number;
    renderH: number;
    targetW: number;
    targetH: number;
    prevPixelRatio: number;
    heartbeatId: number;
    timerId: number;
  } | null>(null);

  const showToastHint = (msg: string, durationMs = 2800) => {
    if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
    setPresentationHint(msg);
    hintTimerRef.current = window.setTimeout(() => setPresentationHint(null), durationMs);
  };

  useEffect(() => {
    explodedTargetRef.current = exploded ? 1 : 0;
    if (prevExplodedRef.current !== exploded) {
      prevExplodedRef.current = exploded;
      syncExplodeCameraRef.current(exploded);
    }
    requestRenderRef.current();
  }, [exploded]);

  useEffect(() => {
    xrayRef.current = xray;
  }, [xray]);

  useEffect(() => {
    presentationRef.current = presentationMode;
    if (!presentationMode && isRecordingRef.current) {
      stopRecordingRef.current();
    }
  }, [presentationMode]);

  useEffect(() => {
    captureAspectRef.current = captureAspect;
  }, [captureAspect]);

  // Keep Presentation Mode stage centered at exact 16:9 or 9:16 proportions
  useEffect(() => {
    const outer = stageOuterRef.current;
    if (!outer || !presentationMode) {
      setStageBounds(null);
      return;
    }

    const updateBounds = () => {
      const ow = outer.clientWidth;
      const oh = outer.clientHeight;
      if (!ow || !oh) return;
      const ratio = captureAspect === '16:9' ? 16 / 9 : 9 / 16;
      let w = ow;
      let h = Math.round(w / ratio);
      if (h > oh) {
        h = oh;
        w = Math.round(h * ratio);
      }
      setStageBounds({ w: Math.max(160, w), h: Math.max(160, h) });
    };

    updateBounds();
    const ro = new ResizeObserver(updateBounds);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [captureAspect, presentationMode]);

  useEffect(() => {
    onSelectRef.current = onSelectCabinet;
  }, [onSelectCabinet]);

  // Core WebGL lifecycle
  const sceneObjectsRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    cabRoot: THREE.Group;
    roomRoot: THREE.Group;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.HemisphereLight;
    rimLight: THREE.DirectionalLight;
    underFillLight: THREE.DirectionalLight;
    floorMat: THREE.MeshStandardMaterial;
    floorTextures: Record<'tiles' | 'timber', THREE.CanvasTexture>;
    matCache: Map<string, THREE.MeshStandardMaterial>;
    texCache: Map<string, THREE.CanvasTexture>;
    clickableMeshes: THREE.Object3D[];
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const bgHex = theme === 'dark' ? 0x131417 : 0xf2efe9;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.024);

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.05, 60);
    camera.position.set(1.6, 1.75, 3.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const studioEnvironment = new RoomEnvironment();
    const environmentTarget = pmrem.fromScene(studioEnvironment, 0.04);
    scene.environment = environmentTarget.texture;
    studioEnvironment.dispose();
    scene.environmentIntensity = 0.30;
    pmrem.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.75;
    controls.maxDistance = 28;
    // Allow full vertical orbiting straight underneath the cabinets (-y) as well as overhead (+y)
    controls.minPolarAngle = 0.04;
    controls.maxPolarAngle = Math.PI - 0.04;
    controls.target.set(0, 1.05, 0);

    // Calibrated lighting with generous ground bounce so cabinet undersides & plinth internals read clearly
    const fillLight = new THREE.HemisphereLight(0xf6f8fc, 0xc7bdb0, 0.62);
    scene.add(fillLight);

    const keyLight = new THREE.DirectionalLight(0xfff6e9, 0.95);
    keyLight.position.set(3.2, 4.8, 3.8);
    keyLight.castShadow = !isSoftwareGl;
    const mobileLike = window.matchMedia('(pointer: coarse)').matches;
    const shadowResolution = Math.min(renderer.capabilities.maxTextureSize, mobileLike || isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.mapSize.set(shadowResolution, shadowResolution);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 16;
    const d = 4.2;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.006;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.28);
    rimLight.position.set(-3, 3.5, -2.5);
    scene.add(rimLight);

    const underFillLight = new THREE.DirectionalLight(0xf5efe6, 0.42);
    underFillLight.position.set(0.8, -3.6, 2.2);
    scene.add(underFillLight);

    // Ground floor plane (automatically hidden during Explode or underneath camera views so lower parts never vanish)
    const floorGeo = new THREE.PlaneGeometry(32, 32);
    const floorMat = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x1a1c20 : 0xe7e3da,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.15,
    });
    const floorTextures = {
      tiles: createPresentationFloorTexture('tiles'),
      timber: createPresentationFloorTexture('timber'),
    };
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Faint non-occluding floor datum grid shown during Explode / underneath inspection
    const explodeGrid = new THREE.GridHelper(
      14,
      28,
      theme === 'dark' ? 0x52525b : 0xa1a1aa,
      theme === 'dark' ? 0x27272a : 0xd4d4d8,
    );
    const gridMats = Array.isArray(explodeGrid.material)
      ? explodeGrid.material
      : [explodeGrid.material];
    for (const gm of gridMats) {
      gm.transparent = true;
      gm.opacity = 0.24;
      gm.depthWrite = false;
    }
    explodeGrid.visible = false;
    scene.add(explodeGrid);

    const roomRoot = new THREE.Group();
    const cabRoot = new THREE.Group();
    scene.add(roomRoot);
    scene.add(cabRoot);

    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const texCache = new Map<string, THREE.CanvasTexture>();
    const clickableMeshes: THREE.Object3D[] = [];

    sceneObjectsRef.current = {
      scene,
      camera,
      renderer,
      controls,
      cabRoot,
      roomRoot,
      keyLight,
      fillLight,
      rimLight,
      underFillLight,
      floorMat,
      floorTextures,
      matCache,
      texCache,
      clickableMeshes,
    };

    // Coalesced render-on-demand + smooth transition loop
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let explodedCurrent = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        let needsAnother = false;

        // Animate exploded separation
        if (Math.abs(explodedCurrent - explodedTargetRef.current) > 0.002) {
          explodedCurrent = THREE.MathUtils.damp(
            explodedCurrent,
            explodedTargetRef.current,
            6.5,
            dt,
          );
          for (const entry of explodablesRef.current) {
            entry.mesh.position
              .copy(entry.basePos)
              .addScaledVector(entry.explodeDir, explodedCurrent);
          }
          needsAnother = true;
        } else if (explodedCurrent !== explodedTargetRef.current) {
          explodedCurrent = explodedTargetRef.current;
          for (const entry of explodablesRef.current) {
            entry.mesh.position
              .copy(entry.basePos)
              .addScaledVector(entry.explodeDir, explodedCurrent);
          }
        }
        explodedCurrentRef.current = explodedCurrent;

        // Smoothly glide camera back to frame full exploded view (cancels immediately on user input)
        if (camTargetGoalRef.current && camPosGoalRef.current) {
          const camLerp = 1 - Math.exp(-5.5 * dt);
          controls.target.lerp(camTargetGoalRef.current, camLerp);
          camera.position.lerp(camPosGoalRef.current, camLerp);
          if (
            controls.target.distanceTo(camTargetGoalRef.current) < 0.005 &&
            camera.position.distanceTo(camPosGoalRef.current) < 0.008
          ) {
            controls.target.copy(camTargetGoalRef.current);
            camera.position.copy(camPosGoalRef.current);
            camTargetGoalRef.current = null;
            camPosGoalRef.current = null;
          } else {
            needsAnother = true;
          }
        }

        // Use assembled geometry. Freeze requested movement while the parts
        // are exploded; resume safely when the cabinet returns to its real position.
        if (explodedCurrent <= 0.000001 && explodedTargetRef.current === 0) {
          const fronts = stepCollisionAwareFronts(animatedPartsRef.current,
            fixedCollisionRef.current, dt, allOpenRef.current);
          if (fronts.active) needsAnother = true;
          if (fronts.stopped.length && !inspectInsideRef.current &&
              now - collisionHintTimeRef.current > 1400) {
            collisionHintTimeRef.current = now;
            const stopped = fronts.stopped[0];
            if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
            const at = stopped.role === 'drawer'
              ? Math.round(stopped.currentOpen * stopped.drawerTravelM * 1000) + ' mm'
              : Math.round(THREE.MathUtils.radToDeg(stopped.currentOpen * stopped.maxAngleRad)) + '°';
            setPresentationHint(`${stopped.label}: limited at ${at} by a nearby cabinet or front. Use Inspect Inside to view contents.`);
            hintTimerRef.current = window.setTimeout(() => setPresentationHint(null), 3200);
          }
        }

        controls.update();

        // Hide opaque floor during Explode OR whenever looking from underneath (y < 0.015m)
        // so plinth rails, cross-supports, kickplates, carcass bottoms & feet are 100% visible!
        const lookingUnderneath = camera.position.y < 0.015;
        const isExplodingVisual = explodedCurrent > 0.015;
        floor.visible = !lookingUnderneath && !isExplodingVisual;
        explodeGrid.visible = lookingUnderneath || isExplodingVisual;

        renderer.render(scene, camera);

        const rec = recordingSessionRef.current;
        if (rec && isRecordingRef.current) {
          rec.recCtx.drawImage(renderer.domElement, 0, 0, rec.targetW, rec.targetH);
          const vTrack = rec.stream.getVideoTracks()[0] as
            | (MediaStreamTrack & { requestFrame?: () => void })
            | undefined;
          vTrack?.requestFrame?.();
        }

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsAnother) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    requestRenderRef.current = requestRender;

    const computeFitForFactor = (factor: number) => {
      for (const entry of explodablesRef.current) {
        entry.mesh.position
          .copy(entry.basePos)
          .addScaledVector(entry.explodeDir, factor);
      }
      cabRoot.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(cabRoot);

      for (const entry of explodablesRef.current) {
        entry.mesh.position
          .copy(entry.basePos)
          .addScaledVector(entry.explodeDir, explodedCurrent);
      }
      cabRoot.updateMatrixWorld(true);

      if (box.isEmpty()) return null;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const vFovRad = THREE.MathUtils.degToRad(camera.fov);
      const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * camera.aspect);
      const fitDistV = (size.y * 0.56) / Math.tan(vFovRad / 2) + size.z * 0.55;
      const fitDistH = (size.x * 0.56) / Math.tan(hFovRad / 2) + size.z * 0.55;
      const neededDist =
        Math.max(
          fitDistV,
          fitDistH,
          Math.max(size.x, size.y, size.z) * 1.45,
          2.2,
        ) * 1.16;
      return { center, neededDist };
    };

    syncExplodeCameraRef.current = (isExploding: boolean) => {
      if (isExploding) {
        preExplodeCamRef.current = {
          pos: camera.position.clone(),
          target: controls.target.clone(),
        };
        userMovedWhileExplodedRef.current = false;
        const fit = computeFitForFactor(1);
        if (!fit) return;
        const dir = camera.position.clone().sub(controls.target);
        const currDist = dir.length();
        if (currDist < 0.05) dir.set(0.55, 0.35, 1.45);
        dir.normalize();
        const goalDist = Math.min(
          controls.maxDistance - 1,
          Math.max(fit.neededDist, currDist * 1.28),
        );
        camTargetGoalRef.current = fit.center;
        camPosGoalRef.current = fit.center.clone().addScaledVector(dir, goalDist);
      } else {
        if (preExplodeCamRef.current && !userMovedWhileExplodedRef.current) {
          camTargetGoalRef.current = preExplodeCamRef.current.target.clone();
          camPosGoalRef.current = preExplodeCamRef.current.pos.clone();
        } else {
          const fit = computeFitForFactor(0);
          if (fit) {
            const dir = camera.position.clone().sub(controls.target);
            if (dir.length() < 0.05) dir.set(0.55, 0.35, 1.45);
            dir.normalize();
            camTargetGoalRef.current = fit.center;
            camPosGoalRef.current = fit.center.clone().addScaledVector(dir, fit.neededDist);
          }
        }
        preExplodeCamRef.current = null;
      }
    };

    const onControlsStart = () => {
      camPosGoalRef.current = null;
      camTargetGoalRef.current = null;
      if (explodedTargetRef.current > 0.5) {
        userMovedWhileExplodedRef.current = true;
      }
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', requestRender);

    const get4KTargetDims = (aspect: '16:9' | '9:16') => {
      const targetW = aspect === '16:9' ? 3840 : 2160;
      const targetH = aspect === '16:9' ? 2160 : 3840;
      const gl = renderer.getContext();
      const maxVp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | number[] | null;
      const maxRb = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) || 4096;
      const maxW = Math.min(maxVp?.[0] ?? 4096, maxRb);
      const maxH = Math.min(maxVp?.[1] ?? 4096, maxRb);
      const scale = Math.min(1, maxW / targetW, maxH / targetH);
      const renderW = Math.max(1, Math.floor(targetW * scale));
      const renderH = Math.max(1, Math.floor(targetH * scale));
      return { targetW, targetH, renderW, renderH };
    };

    const downloadBlob = (blob: Blob, filename: string) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    };

    takeScreenshotRef.current = (aspect: '16:9' | '9:16') => {
      const { targetW, targetH, renderW, renderH } = get4KTargetDims(aspect);
      const ratioTag = aspect === '16:9' ? '16x9' : '9x16';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `CABINETORA_4K_${ratioTag}_${stamp}.png`;

      const rec = recordingSessionRef.current;
      if (rec && isRecordingRef.current) {
        renderer.render(scene, camera);
        rec.recCtx.drawImage(renderer.domElement, 0, 0, rec.targetW, rec.targetH);
        rec.recCanvas.toBlob((blob) => {
          if (blob) {
            downloadBlob(blob, filename);
            showToastHint(`Saved 4K ${aspect} screenshot (${targetW}×${targetH})`);
          }
        }, 'image/png');
        return;
      }

      const prevPixelRatio = renderer.getPixelRatio();
      const prevW = Math.max(120, container.clientWidth);
      const prevH = Math.max(120, container.clientHeight);
      const prevAspect = camera.aspect;

      camera.aspect = targetW / targetH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(renderW, renderH, false);
      renderer.render(scene, camera);

      const finishRestore = () => {
        camera.aspect = prevAspect;
        camera.updateProjectionMatrix();
        renderer.setPixelRatio(prevPixelRatio);
        renderer.setSize(prevW, prevH, false);
        renderer.render(scene, camera);
      };

      if (renderW === targetW && renderH === targetH) {
        renderer.domElement.toBlob((blob) => {
          if (blob) {
            downloadBlob(blob, filename);
            showToastHint(`Saved 4K ${aspect} screenshot (${targetW}×${targetH})`);
          }
          finishRestore();
        }, 'image/png');
      } else {
        const outCanvas = document.createElement('canvas');
        outCanvas.width = targetW;
        outCanvas.height = targetH;
        const ctx = outCanvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
          outCanvas.toBlob((blob) => {
            if (blob) {
              downloadBlob(blob, filename);
              showToastHint(`Saved 4K ${aspect} screenshot (${targetW}×${targetH})`);
            }
            finishRestore();
          }, 'image/png');
        } else {
          finishRestore();
        }
      }
    };

    stopRecordingRef.current = () => {
      const rec = recordingSessionRef.current;
      if (!rec) {
        isRecordingRef.current = false;
        setIsRecording(false);
        setRecordingSeconds(0);
        return;
      }
      isRecordingRef.current = false;
      window.clearInterval(rec.heartbeatId);
      window.clearInterval(rec.timerId);
      setIsRecording(false);
      setRecordingSeconds(0);

      if (rec.recorder.state !== 'inactive') {
        rec.recorder.stop();
      } else {
        rec.stream.getTracks().forEach((t) => t.stop());
        recordingSessionRef.current = null;
        renderer.setPixelRatio(rec.prevPixelRatio);
        onResize();
      }
    };

    startRecordingRef.current = (aspect: '16:9' | '9:16') => {
      if (isRecordingRef.current) return;
      if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
        showToastHint('4K video recording is not supported in this browser', 3600);
        return;
      }

      const dims = get4KTargetDims(aspect);
      const targetW = dims.targetW;
      const targetH = dims.targetH;
      // Keep Software WebGL responsive while streaming full 4K output canvas
      const renderW = isSoftwareGl ? (aspect === '16:9' ? 1280 : 720) : dims.renderW;
      const renderH = isSoftwareGl ? (aspect === '16:9' ? 720 : 1280) : dims.renderH;

      const recCanvas = document.createElement('canvas');
      recCanvas.width = targetW;
      recCanvas.height = targetH;
      const recCtx = recCanvas.getContext('2d', { alpha: false });
      if (!recCtx) {
        showToastHint('Could not initialize 4K capture canvas', 3200);
        return;
      }
      recCtx.imageSmoothingEnabled = true;
      recCtx.imageSmoothingQuality = 'high';

      const stream = recCanvas.captureStream(30);
      const candidates: Array<{ mimeType?: string; videoBitsPerSecond?: number }> = [
        { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 28_000_000 },
        { mimeType: 'video/mp4;codecs=avc1.640033', videoBitsPerSecond: 28_000_000 },
        { mimeType: 'video/mp4;codecs=avc1.4D4033', videoBitsPerSecond: 24_000_000 },
        { mimeType: 'video/mp4', videoBitsPerSecond: 24_000_000 },
        { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 24_000_000 },
        { mimeType: 'video/webm', videoBitsPerSecond: 20_000_000 },
        {},
      ];

      let recorder: MediaRecorder | null = null;
      for (const opt of candidates) {
        if (opt.mimeType && !MediaRecorder.isTypeSupported(opt.mimeType)) continue;
        try {
          recorder = new MediaRecorder(stream, opt);
          break;
        } catch {
          recorder = null;
        }
      }

      if (!recorder) {
        stream.getTracks().forEach((t) => t.stop());
        showToastHint('No supported 4K video encoder found in this browser', 3600);
        return;
      }

      const prevPixelRatio = renderer.getPixelRatio();
      const chunks: BlobPart[] = [];
      const ratioTag = aspect === '16:9' ? '16x9' : '9x16';

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onerror = () => {
        showToastHint('Recording stopped due to encoder limit', 3400);
        stopRecordingRef.current();
      };

      recorder.onstop = () => {
        const mime = recorder?.mimeType || 'video/webm';
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        if (chunks.length > 0) {
          const blob = new Blob(chunks, { type: mime });
          downloadBlob(blob, `CABINETORA_4K_${ratioTag}_${stamp}.${ext}`);
          showToastHint(`Saved 4K ${aspect} video (${targetW}×${targetH})`, 3200);
        }
        stream.getTracks().forEach((t) => t.stop());
        recordingSessionRef.current = null;
        renderer.setPixelRatio(prevPixelRatio);
        onResize();
      };

      camera.aspect = targetW / targetH;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(1);
      renderer.setSize(renderW, renderH, false);
      renderer.render(scene, camera);
      recCtx.drawImage(renderer.domElement, 0, 0, targetW, targetH);

      const heartbeatId = window.setInterval(() => {
        const activeRec = recordingSessionRef.current;
        if (!activeRec || !isRecordingRef.current) return;
        activeRec.recCtx.drawImage(
          renderer.domElement,
          0,
          0,
          activeRec.targetW,
          activeRec.targetH,
        );
        const vTrack = activeRec.stream.getVideoTracks()[0] as
          | (MediaStreamTrack & { requestFrame?: () => void })
          | undefined;
        vTrack?.requestFrame?.();
      }, 33);

      const startedAt = Date.now();
      const timerId = window.setInterval(() => {
        setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
      }, 250);

      recordingSessionRef.current = {
        recorder,
        stream,
        recCanvas,
        recCtx,
        renderW,
        renderH,
        targetW,
        targetH,
        prevPixelRatio,
        heartbeatId,
        timerId,
      };
      isRecordingRef.current = true;
      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start(500);
      showToastHint(`Recording 4K ${aspect} (${targetW}×${targetH}) — orbit or tap doors live`);
    };

    recenterCameraRef.current = () => {
      camPosGoalRef.current = null;
      camTargetGoalRef.current = null;
      const fit = computeFitForFactor(explodedCurrent);
      if (!fit) return;
      controls.target.copy(fit.center);
      const dir = new THREE.Vector3(0.55, 0.35, 1.45).normalize();
      camera.position.copy(fit.center).addScaledVector(dir, fit.neededDist);
      controls.update();
      requestRender();
    };

    toggleUnderneathCameraRef.current = (toUnder: boolean) => {
      const fit = computeFitForFactor(explodedCurrent);
      if (!fit) return;
      camTargetGoalRef.current = fit.center.clone();
      const dir = toUnder
        ? new THREE.Vector3(0.42, -0.78, 1.05).normalize()
        : new THREE.Vector3(0.55, 0.35, 1.45).normalize();
      const targetPos = fit.center.clone().addScaledVector(dir, Math.max(2.0, fit.neededDist * 0.92));
      if (toUnder) {
        targetPos.y = Math.min(-0.65, targetPos.y);
      }
      camPosGoalRef.current = targetPos;
      requestRender();
    };

    // Raycast tap detection (distinguishing tap vs orbit drag)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 7) return; // Was an orbit/pan drag, not a tap

      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(clickableMeshes, false).filter(hit => {
        // Three.js raycasting can hit a mesh whose parent group is hidden.
        // In inspection mode let users pick the visible internal parts.
        for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) {
          if (!node.visible) return false;
        }
        return true;
      });
      if (hits.length === 0) {
        if (!presentationRef.current) onSelectRef.current(null);
        return;
      }

      const hitObj = hits[0].object;
      const animKey: string | undefined = hitObj.userData.animKey;
      const cabId: string | undefined = hitObj.userData.cabinetId;

      if (presentationRef.current && animKey) {
        const entry = animatedPartsRef.current.find((a) => a.key === animKey);
        if (entry) {
          const isCornerDoor = entry.role === 'corner_door_x' || entry.role === 'corner_door_z';
          const showHardwareHint = (msg: string) => {
            if (hintTimerRef.current) window.clearTimeout(hintTimerRef.current);
            setPresentationHint(msg);
            hintTimerRef.current = window.setTimeout(() => setPresentationHint(null), 2600);
          };

          if (isCornerDoor) {
            const sibling = animatedPartsRef.current.find(
              (a) =>
                a.cabinetId === entry.cabinetId &&
                a.key !== entry.key &&
                (a.role === 'corner_door_x' || a.role === 'corner_door_z'),
            );
            const nextVal = entry.targetOpen > 0.5 ? 0 : 1;

            // Corner sequential rule: door with handle opens 1st before opening the 2nd door
            if (entry.cornerDoorOrder === 'second' && sibling && nextVal === 1 && sibling.targetOpen < 0.5) {
              sibling.targetOpen = 1;
              if (sibling.hingeType === 'push_tip_on') sibling.pressPhase = 0.001;
              showHardwareHint('Handle door opens first — tap inner door again to open it');
              requestRender();
              return;
            }

            // Closing the handle door also closes the 2nd door cleanly
            if (entry.cornerDoorOrder === 'lead' && sibling && nextVal === 0 && sibling.targetOpen > 0.5) {
              sibling.targetOpen = 0;
            }

            entry.collisionBlocked = false;
            entry.targetOpen = nextVal;
            if (nextVal === 1 && entry.hingeType === 'push_tip_on' && entry.currentOpen < 0.04) {
              entry.pressPhase = 0.001;
            }
            const hwAction =
              nextVal === 1
                ? entry.hingeType === 'push_tip_on'
                  ? 'Push-to-Open'
                  : 'Opening'
                : entry.hingeType === 'soft_close_110' || entry.hingeType === 'corner_165'
                  ? 'Soft-Closing'
                  : 'Closing';
            showHardwareHint(`${entry.label} · ${HINGE_HW_NAMES[entry.hingeType]} (${hwAction})`);
            requestRender();
            return;
          }

          const nextVal = entry.targetOpen > 0.5 ? 0 : 1;
          entry.collisionBlocked = false;
          entry.targetOpen = nextVal;
          if (entry.role === 'drawer') {
            const action =
              nextVal === 1
                ? entry.runnerType === 'standard_roller'
                  ? `Opening ${Math.round(entry.drawerTravelM * 1000)} mm`
                  : `Full Ext. ${Math.round(entry.drawerTravelM * 1000)} mm`
                : entry.runnerType === 'soft_close_undermount'
                  ? 'Soft-Closing'
                  : 'Closing';
            showHardwareHint(`${entry.label} · ${RUNNER_HW_NAMES[entry.runnerType]} (${action})`);
          } else {
            if (nextVal === 1 && entry.hingeType === 'push_tip_on' && entry.currentOpen < 0.04) {
              entry.pressPhase = 0.001;
            }
            const action =
              nextVal === 1
                ? entry.hingeType === 'push_tip_on'
                  ? 'Pop Open'
                  : `Opening ${Math.round(THREE.MathUtils.radToDeg(entry.maxAngleRad))}°`
                : entry.hingeType === 'soft_close_110'
                  ? 'Soft-Closing'
                  : 'Closing';
            showHardwareHint(`${entry.label} · ${HINGE_HW_NAMES[entry.hingeType]} (${action})`);
          }
          requestRender();
          return;
        }
      }

      if (!presentationRef.current && cabId) {
        onSelectRef.current(cabId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(120, container.clientWidth);
      const h = Math.max(120, container.clientHeight);
      if (isRecordingRef.current) {
        return;
      }
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      requestRender();
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    requestRender();

    return () => {
      if (isRecordingRef.current) {
        stopRecordingRef.current();
      }
      if (hintTimerRef.current) {
        window.clearTimeout(hintTimerRef.current);
      }
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      matCache.forEach((m) => m.dispose());
      texCache.forEach((t) => t.dispose());
      floorGeo.dispose();
      floorMat.dispose();
      Object.values(floorTextures).forEach((t) => t.dispose());
      environmentTarget.dispose();
      explodeGrid.geometry.dispose();
      gridMats.forEach((gm) => gm.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneObjectsRef.current = null;
    };
  }, []);

  // Update theme background & lighting preset without recreating WebGLRenderer
  useEffect(() => {
    const obj = sceneObjectsRef.current;
    if (!obj) return;
    const isDark = theme === 'dark';
    let bgHex = isDark ? 0x131417 : 0xf2efe9;

    if (lightingPreset === 'warm') {
      bgHex = isDark ? 0x181512 : 0xf5efe6;
      obj.keyLight.color.setHex(0xffe4bc);
      obj.keyLight.intensity = 1.04;
      obj.fillLight.intensity = 0.38;
      obj.rimLight.color.setHex(0xfde68a);
      obj.rimLight.intensity = 0.24;
    } else if (lightingPreset === 'showroom') {
      bgHex = isDark ? 0x0f1216 : 0xedf1f5;
      obj.keyLight.color.setHex(0xffffff);
      obj.keyLight.intensity = 1.08;
      obj.fillLight.intensity = 0.48;
      obj.rimLight.color.setHex(0xbae6fd);
      obj.rimLight.intensity = 0.32;
    } else {
      obj.keyLight.color.setHex(0xfff6e9);
      obj.keyLight.intensity = 0.98;
      obj.fillLight.intensity = 0.44;
      obj.rimLight.color.setHex(0xdbeafe);
      obj.rimLight.intensity = 0.28;
    }

    if (presentationMode) {
      if (lightingPreset === 'studio') {
        bgHex = isDark ? 0x151a20 : 0xeff2f6;
        obj.keyLight.color.setHex(0xfffaf2);
        obj.keyLight.intensity = 1.06;
        obj.fillLight.intensity = 0.55;
        obj.rimLight.color.setHex(0xf0f5ff);
        obj.rimLight.intensity = 0.23;
      }
      obj.scene.environmentIntensity = 0.43;
      obj.renderer.toneMappingExposure = 0.98;
      obj.underFillLight.intensity = 0.12;
    } else {
      obj.scene.environmentIntensity = 0.30;
      obj.renderer.toneMappingExposure = 0.92;
      obj.underFillLight.intensity = 0.42;
    }
    obj.floorMat.map = presentationMode && presentationFloor !== 'plain'
      ? obj.floorTextures[presentationFloor] : null;
    obj.floorMat.color.setHex(presentationMode
      ? isDark ? 0x777b83 : presentationFloor === 'timber' ? 0xffffff : 0xe8ebef
      : isDark ? 0x1a1c20 : 0xe7e3da);
    obj.floorMat.roughness = presentationMode ? 0.76 : 0.88;
    obj.floorMat.needsUpdate = true;
    obj.scene.background = new THREE.Color(bgHex);
    obj.scene.fog = new THREE.FogExp2(bgHex, presentationMode ? 0.012 : 0.024);
    requestRenderRef.current();
  }, [lightingPreset, theme, presentationMode, presentationFloor]);

  // Rebuild 3D room & cabinet geometry whenever project data / xray / room walls change
  useEffect(() => {
    const obj = sceneObjectsRef.current;
    if (!obj) return;
    const {
      cabRoot,
      roomRoot,
      matCache,
      texCache,
      clickableMeshes,
      renderer,
    } = obj;

    // Clear previous meshes & seam lines and dispose per-build geometries
    const clearGroup = (grp: THREE.Group) => {
      grp.traverse((child) => {
        if ((child as THREE.Mesh).isMesh || (child as THREE.LineSegments).isLineSegments) {
          (child as THREE.Mesh | THREE.LineSegments).geometry.dispose();
        }
      });
      grp.clear();
    };
    clearGroup(cabRoot);
    clearGroup(roomRoot);
    clickableMeshes.length = 0;

    const seamLineMat = new THREE.LineBasicMaterial({
      color: theme === 'dark' ? 0x09090b : 0x27272a,
      transparent: true,
      opacity: presentationMode ? 0.065 : theme === 'dark' ? 0.36 : 0.22,
    });
    const seamLineXrayMat = new THREE.LineBasicMaterial({
      color: theme === 'dark' ? 0x71717a : 0x52525b,
      transparent: true,
      opacity: 0.24,
    });
    const attachBoardSeam = (
      target: THREE.Mesh,
      sourceGeo: THREE.BufferGeometry,
      isXrayMat: boolean,
    ) => {
      const edges = new THREE.EdgesGeometry(sourceGeo, 35);
      const lines = new THREE.LineSegments(edges, isXrayMat ? seamLineXrayMat : seamLineMat);
      lines.raycast = () => {};
      target.add(lines);
    };

    // Preserve current open/close states by animKey
    const prevOpenMap = new Map(
      animatedPartsRef.current.map((a) => [a.key, a.targetOpen]),
    );
    animatedPartsRef.current = [];
    fixedCollisionRef.current = [];
    explodablesRef.current = [];

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const colorMap = buildColorLookupMap(colors);
    const boardTextureSize = (colorId: string): BoardTextureSize | undefined => {
      const col = colorMap.get(colorId) ?? colors[0];
      if (!col) return undefined;
      return getUploadedBoardTexture(col.id) ?? (col.isWoodgrain ? { width: 256, height: 256 } : undefined);
    };

    const getBoardMaterial = (
      colorId: string,
      transparentMode = false,
      isEdgeBand = false,
    ): THREE.MeshStandardMaterial => {
      const col = colorMap.get(colorId) ?? colors[0];
      const uploaded = getUploadedBoardTexture(col.id);
      const texKey = `board__${col.id}__${col.hex}__${col.isWoodgrain}`;
      const key = `${texKey}__${col.finish}__${transparentMode ? 'xray' : 'solid'}__${isEdgeBand ? 'edge' : 'face'}`;
      const existing = matCache.get(key);
      if (existing) return existing;

      let tex = texCache.get(texKey);
      if (!tex && !isEdgeBand) {
        const boardTex = createMelamineTexture(col.hex, col.isWoodgrain, Math.min(maxAniso, 8));
        tex = boardTex;
        texCache.set(texKey, boardTex);
        if (col.isWoodgrain || uploaded) {
          boardTex.wrapS = boardTex.wrapT = THREE.MirroredRepeatWrapping;
        }
        if (uploaded) {
          const image = new Image();
          image.onload = () => {
            if (sceneObjectsRef.current !== obj || texCache.get(texKey) !== boardTex) return;
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;

            const context = canvas.getContext('2d');
            if (!context) return;

            context.drawImage(image, 0, 0);

            boardTex.dispose();
            boardTex.image = canvas;
            boardTex.needsUpdate = true;
            requestRenderRef.current();
          };
          // The existing procedural woodgrain remains visible if a download fails.
          image.src = uploaded.url;
        }
      }

      const roughness =
        uploaded ? 0.74 : col.finish === 'Gloss' ? 0.16 : col.finish === 'Matt' ? 0.82 : 0.62;

      const mat = new THREE.MeshStandardMaterial({
        map: isEdgeBand ? null : (tex ?? null),
        color: isEdgeBand ? new THREE.Color(col.hex) : new THREE.Color(0xffffff),
        roughness: isEdgeBand ? 0.55 : roughness,
        metalness: 0,
        envMapIntensity: col.finish === 'Gloss' ? 0.55 : 0.29,
        transparent: transparentMode,
        opacity: transparentMode ? 0.24 : 1,
        depthWrite: !transparentMode,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getWorktopMaterial = (
      patternId: string | undefined,
      transparentMode = false,
    ): THREE.MeshStandardMaterial => {
      const pattern = getWorktopPattern(patternId);
      const key = `wt__${pattern.id}__${transparentMode ? 'xray' : 'solid'}`;
      const existing = matCache.get(key);
      if (existing) return existing;

      let tex = texCache.get(`wt__${pattern.id}`);
      if (!tex) {
        tex = createWorktopTexture(pattern, maxAniso);
        texCache.set(`wt__${pattern.id}`, tex);
      }

      const roughness =
        pattern.finish === 'Gloss' || pattern.finish === 'Polished'
          ? 0.15
          : pattern.finish === 'Matt' || pattern.finish === 'Honed'
            ? 0.62
            : 0.42;

      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        color: new THREE.Color(0xffffff),
        roughness,
        metalness: 0.04,
        envMapIntensity: pattern.finish === 'Gloss' || pattern.finish === 'Polished' ? 0.52 : 0.25,
        transparent: transparentMode,
        opacity: transparentMode ? 0.28 : 1,
        depthWrite: !transparentMode,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getMetalMaterial = (
      finish: 'brushed' | 'black' | 'silver' | HandleColor,
    ) => {
      const key = `metal__${finish}`;
      const existing = matCache.get(key);
      if (existing) return existing;

      let color: string | number = 0xb8bcc2;
      let metalness = 0.88;
      let roughness = 0.24;

      if (finish === 'black') {
        color = 0x181a1c;
        metalness = 0.28;
        roughness = 0.4;
      } else if (finish === 'silver') {
        color = 0xd4d4d8;
        metalness = 0.88;
        roughness = 0.24;
      } else if (finish === 'brushed') {
        color = 0xb8bcc2;
        metalness = 0.88;
        roughness = 0.28;
      } else {
        const opt = getHandleColorOption(finish);
        color = opt.hex;
        metalness = opt.metalness;
        roughness = opt.roughness;
      }

      const mat = new THREE.MeshStandardMaterial({
        color,
        metalness,
        roughness,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getGlassMaterial = (kind: 'clear' | 'tinted' | 'window') => {
      const key = `glass__${kind}`;
      const existing = matCache.get(key);
      if (existing) return existing;
      const mat = new THREE.MeshStandardMaterial({
        color: kind === 'window' ? 0xbae6fd : kind === 'clear' ? 0xdbeafe : 0x161b22,
        transparent: true,
        opacity: kind === 'window' ? 0.38 : kind === 'clear' ? 0.24 : 0.52,
        roughness: 0.08,
        metalness: 0.14,
        depthWrite: false,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getMasoniteMaterials = (
      transparentMode = false,
      whiteInteriorFace = false,
    ) => {
      const suffix = transparentMode ? 'xray' : 'solid';
      const frontTone = whiteInteriorFace ? 'white' : 'brown';
      const frontKey = `masonite__front__${frontTone}__${suffix}`;
      const meshKey = `masonite__mesh__${suffix}`;
      const edgeKey = `masonite__edge__${suffix}`;

      let frontMat = matCache.get(frontKey);
      if (!frontMat) {
        const texKey = `masonite__${frontTone}_front`;
        let frontTex = texCache.get(texKey);
        if (!frontTex) {
          frontTex = createMasoniteTexture(
            whiteInteriorFace ? 'white_front' : 'brown_front',
            maxAniso,
          );
          texCache.set(texKey, frontTex);
        }
        frontMat = new THREE.MeshStandardMaterial({
          map: frontTex,
          color: new THREE.Color(0xffffff),
          roughness: whiteInteriorFace ? 0.45 : 0.62,
          metalness: 0.02,
          envMapIntensity: whiteInteriorFace ? 0.28 : 0.16,
          transparent: transparentMode,
          opacity: transparentMode ? 0.28 : 1,
          depthWrite: !transparentMode,
        });
        matCache.set(frontKey, frontMat);
      }

      let meshMat = matCache.get(meshKey);
      if (!meshMat) {
        let meshTex = texCache.get('masonite__mesh');
        if (!meshTex) {
          meshTex = createMasoniteTexture('brown_mesh', maxAniso);
          texCache.set('masonite__mesh', meshTex);
        }
        meshMat = new THREE.MeshStandardMaterial({
          map: meshTex,
          color: new THREE.Color(0xffffff),
          roughness: 0.9,
          metalness: 0.01,
          envMapIntensity: 0.08,
          transparent: transparentMode,
          opacity: transparentMode ? 0.28 : 1,
          depthWrite: !transparentMode,
        });
        matCache.set(meshKey, meshMat);
      }

      let edgeMat = matCache.get(edgeKey);
      if (!edgeMat) {
        edgeMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color('#54331D'),
          roughness: 0.85,
          metalness: 0.01,
          transparent: transparentMode,
          opacity: transparentMode ? 0.28 : 1,
          depthWrite: !transparentMode,
        });
        matCache.set(edgeKey, edgeMat);
      }

      // [+x, -x, +y, -y, +z (interior face), -z (rear brown mesh face)]
      return [edgeMat, edgeMat, edgeMat, edgeMat, frontMat, meshMat];
    };

    const getGrooveChannelMaterial = () => {
      const key = 'groove__channel';
      const existing = matCache.get(key);
      if (existing) return existing;
      const mat = new THREE.MeshStandardMaterial({
        color: 0x0f766e,
        roughness: 0.72,
        metalness: 0.04,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getTimberMaterial = (transparentMode = false) => {
      const key = `timber__${transparentMode ? 'xray' : 'solid'}`;
      const existing = matCache.get(key);
      if (existing) return existing;
      const mat = new THREE.MeshStandardMaterial({
        color: 0xc69f6d,
        roughness: 0.78,
        metalness: 0.02,
        transparent: transparentMode,
        opacity: transparentMode ? 0.3 : 1,
        depthWrite: !transparentMode,
      });
      matCache.set(key, mat);
      return mat;
    };

    const getHardwarePlasticMaterial = (kind: 'damper' | 'epoxy') => {
      const key = `hw__${kind}`;
      const existing = matCache.get(key);
      if (existing) return existing;
      const mat = new THREE.MeshStandardMaterial({
        color: kind === 'damper' ? 0x3f3f46 : 0xf4f4f5,
        roughness: kind === 'damper' ? 0.48 : 0.32,
        metalness: kind === 'damper' ? 0.18 : 0.12,
      });
      matCache.set(key, mat);
      return mat;
    };

    const wallW_m = run.wallWidth * MM;
    const wallH_m = run.wallHeight * MM;
    const roomD_m = run.roomDepth * MM;
    const centerOffsetX = -wallW_m / 2;
    const maxNailedTbMm = run.cabinets.reduce(
      (mx, c) =>
        c.type !== 'island' && c.materials.backMount === 'nailed'
          ? Math.max(mx, c.materials.backThickness ?? 3)
          : mx,
      0,
    );
    const nailedWallOff = maxNailedTbMm * MM;

    // Room backdrop walls & architectural windows / doors
    if (showRoomWalls && (run.backWall || run.leftWall || run.rightWall)) {
      const wallMat = new THREE.MeshStandardMaterial({
        color: run.wallColor || '#EDEAE3',
        roughness: 0.9,
        metalness: 0,
      });
      if (run.backWall) {
        const backWall = new THREE.Mesh(
          new THREE.BoxGeometry(wallW_m + 0.2, wallH_m, 0.08),
          wallMat,
        );
        backWall.position.set(0, wallH_m / 2, -0.04 - nailedWallOff);
        backWall.receiveShadow = true;
        roomRoot.add(backWall);
        explodablesRef.current.push({
          mesh: backWall,
          basePos: backWall.position.clone(),
          explodeDir: new THREE.Vector3(0, 0, -1.55),
        });
      }

      if (run.leftWall) {
        const lw = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, wallH_m, roomD_m + nailedWallOff),
          wallMat,
        );
        lw.position.set(centerOffsetX - 0.04, wallH_m / 2, (roomD_m - nailedWallOff) / 2);
        lw.receiveShadow = true;
        roomRoot.add(lw);
        explodablesRef.current.push({
          mesh: lw,
          basePos: lw.position.clone(),
          explodeDir: new THREE.Vector3(-1.35, 0, 0),
        });
      }
      if (run.rightWall) {
        const rw = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, wallH_m, roomD_m + nailedWallOff),
          wallMat,
        );
        rw.position.set(-centerOffsetX + 0.04, wallH_m / 2, (roomD_m - nailedWallOff) / 2);
        rw.receiveShadow = true;
        roomRoot.add(rw);
        explodablesRef.current.push({
          mesh: rw,
          basePos: rw.position.clone(),
          explodeDir: new THREE.Vector3(1.35, 0, 0),
        });
      }

      // Render architectural windows and room doors
      for (const op of run.openings ?? []) {
        if (op.wall === 'back' && !run.backWall) continue;
        if (op.wall === 'left' && !run.leftWall) continue;
        if (op.wall === 'right' && !run.rightWall) continue;
        const ow = Math.max(0.3, op.width * MM);
        const oh = Math.max(0.4, op.height * MM);
        const sill = op.kind === 'door' ? 0 : Math.max(0, op.sillHeight * MM);
        const off = op.offset * MM;

        const opGrp = new THREE.Group();
        if (op.wall === 'back') {
          opGrp.position.set(centerOffsetX + off + ow / 2, sill + oh / 2, 0.008 - nailedWallOff);
        } else if (op.wall === 'left') {
          opGrp.rotation.y = Math.PI / 2;
          opGrp.position.set(centerOffsetX + 0.008, sill + oh / 2, off + ow / 2);
        } else {
          opGrp.rotation.y = -Math.PI / 2;
          opGrp.position.set(-centerOffsetX - 0.008, sill + oh / 2, off + ow / 2);
        }

        const frameMat = getMetalMaterial(op.kind === 'window' ? 'black' : 'silver');
        const fw = 0.045;
        const fd = 0.032;
        const leftBar = new THREE.Mesh(new THREE.BoxGeometry(fw, oh, fd), frameMat);
        leftBar.position.set(-ow / 2 + fw / 2, 0, 0);
        const rightBar = new THREE.Mesh(new THREE.BoxGeometry(fw, oh, fd), frameMat);
        rightBar.position.set(ow / 2 - fw / 2, 0, 0);
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(ow - 2 * fw, fw, fd), frameMat);
        topBar.position.set(0, oh / 2 - fw / 2, 0);
        const botBar = new THREE.Mesh(
          new THREE.BoxGeometry(ow + (op.kind === 'window' ? 0.04 : -2 * fw), fw * 0.8, fd + (op.kind === 'window' ? 0.025 : 0)),
          frameMat,
        );
        botBar.position.set(0, -oh / 2 + fw * 0.4, op.kind === 'window' ? 0.012 : 0);
        opGrp.add(leftBar, rightBar, topBar);

        if (op.kind === 'window') {
          opGrp.add(botBar);
          if (ow > 0.85) {
            const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.03, oh - fw * 1.8, fd * 0.7), frameMat);
            opGrp.add(mullion);
          }
          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(ow - fw * 1.8, oh - fw * 1.8, 0.008),
            getGlassMaterial('window'),
          );
          opGrp.add(glass);
        } else {
          const doorLeafMat = getBoardMaterial('pgb-nata', false, false);
          const leaf = new THREE.Mesh(
            new THREE.BoxGeometry(ow - fw * 2, oh - fw, 0.022),
            doorLeafMat,
          );
          leaf.position.set(0, -fw / 2, 0);
          const knob = new THREE.Mesh(
            new THREE.BoxGeometry(0.11, 0.02, 0.035),
            getMetalMaterial('chrome'),
          );
          knob.position.set(ow / 2 - fw - 0.09, -oh / 2 + 1.0, 0.02);
          opGrp.add(leaf, knob);
        }
        roomRoot.add(opGrp);
        explodablesRef.current.push({
          mesh: opGrp,
          basePos: opGrp.position.clone(),
          explodeDir:
            op.wall === 'back'
              ? new THREE.Vector3(0, 0, -1.55)
              : op.wall === 'left'
                ? new THREE.Vector3(-1.35, 0, 0)
                : new THREE.Vector3(1.35, 0, 0),
        });
      }
    }

    // Build 6-face BoxGeometry material array showing edging colour on physically banded edges
    const buildBoxMaterials = (
      boardColorId: string,
      edging: EdgeSpec,
      orientation: ComponentOrientation,
      verticalFaceAxis: VerticalFaceAxis,
      w: number,
      h: number,
      d: number,
      transparentMode: boolean,
    ) => {
      const faceMat = getBoardMaterial(boardColorId, transparentMode, false);
      const edgeMat = getBoardMaterial(
        edging.colorId || boardColorId,
        transparentMode,
        true,
      );
      const resolved = resolvePhysicalEdges(edging, orientation, verticalFaceAxis);
      // Three.js BoxGeometry materials order: [+x, -x, +y, -y, +z, -z]
      if (orientation === 'horizontal' || (h <= w && h <= d)) {
        // Horizontal shelf/top/bottom: W runs Z (front/back), L runs X (left/right)
        return [
          resolved.right ? edgeMat : faceMat,
          resolved.left ? edgeMat : faceMat,
          faceMat,
          faceMat,
          resolved.front ? edgeMat : faceMat,
          resolved.back ? edgeMat : faceMat,
        ];
      }
      if (verticalFaceAxis === 'side' || (w <= h && w <= d)) {
        // Side-oriented vertical gable/divider: X faces are broad faces, Y is Top/Bottom, Z is Front/Back
        return [
          faceMat,
          faceMat,
          resolved.top ? edgeMat : faceMat,
          resolved.bottom ? edgeMat : faceMat,
          resolved.left ? edgeMat : faceMat,
          resolved.right ? edgeMat : faceMat,
        ];
      }
      // Front-oriented vertical door/drawer front/back/filler/kickplate: Z faces are broad faces
      return [
        resolved.right ? edgeMat : faceMat,
        resolved.left ? edgeMat : faceMat,
        resolved.top ? edgeMat : faceMat,
        resolved.bottom ? edgeMat : faceMat,
        faceMat,
        faceMat,
      ];
    };

    const addHandleToGroup = (
      parent: THREE.Group,
      cab: CabinetSpec,
      _partKey: string,
      pw_m: number,
      ph_m: number,
      pd_m: number,
      role: string,
      localCenterX: number,
      localCenterY: number,
      frontZ: number,
    ) => {
      if (cab.handleType === 'push_to_open') return; // Zero handles, zero grooves

      const effHw = resolveEffectiveHandleSpecs(
        cab,
        colors,
        Math.round(pw_m / MM),
      );
      const effLenMm = effHw.overallLengthMm > 0 ? effHw.overallLengthMm : cab.handleLength;
      const handleCountPerFront = effHw.handleCountPerFront;

      // Routed integrated finger groove (flush dark channel, no protruding hardware)
      if (cab.handleType === 'groove') {
        const grooveMat = new THREE.MeshStandardMaterial({
          color: 0x16171a,
          roughness: 0.68,
          metalness: 0.12,
          envMapIntensity: 0.2,
        });
        if (role === 'drawer' || role === 'door_top_lift') {
          const gW = Math.max(0.06, pw_m * 0.86);
          const gStrip = new THREE.Mesh(
            new THREE.BoxGeometry(gW, 0.015, 0.008),
            grooveMat,
          );
          const gy =
            role === 'door_top_lift'
              ? localCenterY - ph_m / 2 + 0.01
              : localCenterY + ph_m / 2 - 0.01;
          gStrip.position.set(localCenterX, gy, frontZ + pd_m / 2 - 0.002);
          parent.add(gStrip);
          return;
        }
        const gLen = Math.min(ph_m * 0.76, Math.max(0.14, effLenMm * MM));
        let gy = localCenterY;
        if (cab.handlePosition === 'top') gy = localCenterY + ph_m / 2 - Math.max(0.04, gLen / 2 + 0.02);
        else if (cab.handlePosition === 'bottom') gy = localCenterY - ph_m / 2 + Math.max(0.04, gLen / 2 + 0.02);

        if (role === 'corner_door_z') {
          const gStrip = new THREE.Mesh(new THREE.BoxGeometry(0.008, gLen, 0.015), grooveMat);
          gStrip.position.set(localCenterX + pw_m / 2 - 0.002, gy, frontZ + pd_m / 2 - 0.01);
          parent.add(gStrip);
          return;
        }
        const isLeft = role === 'door_left' || role === 'top_door_left';
        const gx = isLeft
          ? localCenterX + pw_m / 2 - 0.011
          : localCenterX - pw_m / 2 + 0.011;
        const gStrip = new THREE.Mesh(new THREE.BoxGeometry(0.015, gLen, 0.008), grooveMat);
        gStrip.position.set(gx, gy, frontZ + pd_m / 2 - 0.002);
        parent.add(gStrip);
        return;
      }

      const metalMat = getMetalMaterial(effHw.finish);
      const len_m = Math.min(
        role === 'drawer' || role === 'door_top_lift' ? pw_m * 0.65 : ph_m * 0.7,
        effLenMm * MM,
      );

      const buildSingleHandleGroup = () => {
        const hGroup = new THREE.Group();
        if (cab.handleType === 'knob') {
          const knob = new THREE.Mesh(
            new THREE.CylinderGeometry(0.013, 0.01, 0.022, 16),
            metalMat,
          );
          knob.rotation.x = Math.PI / 2;
          knob.position.z = 0.011;
          hGroup.add(knob);
        } else if (cab.handleType === 'finger_pull') {
          const pullW =
            role === 'drawer' || role === 'door_top_lift'
              ? handleCountPerFront === 2
                ? Math.min(0.24, pw_m * 0.34)
                : pw_m * 0.85
              : pw_m * 0.92;
          const bar = new THREE.Mesh(
            new THREE.BoxGeometry(pullW, 0.018, 0.012),
            metalMat,
          );
          bar.position.z = 0.006;
          hGroup.add(bar);
        } else {
          const isHorizontal = role === 'drawer' || role === 'door_top_lift';
          const barLen = isHorizontal
            ? Math.min(handleCountPerFront === 2 ? pw_m * 0.34 : pw_m * 0.7, len_m)
            : len_m;
          const barGeo = new THREE.CylinderGeometry(0.006, 0.006, barLen, 12);
          const bar = new THREE.Mesh(barGeo, metalMat);
          if (isHorizontal) bar.rotation.z = Math.PI / 2;
          bar.position.z = 0.026;
          hGroup.add(bar);

          const standoffOffset = barLen * 0.36;
          for (const s of [-1, 1]) {
            const post = new THREE.Mesh(
              new THREE.CylinderGeometry(0.0045, 0.0045, 0.024, 10),
              metalMat,
            );
            post.rotation.x = Math.PI / 2;
            if (isHorizontal) post.position.set(s * standoffOffset, 0, 0.013);
            else post.position.set(0, s * standoffOffset, 0.013);
            hGroup.add(post);
          }
        }
        return hGroup;
      };

      if (role === 'corner_door_z') {
        const hGroup = buildSingleHandleGroup();
        let hy = localCenterY;
        if (cab.handlePosition === 'top') hy = localCenterY + ph_m / 2 - Math.max(0.045, len_m / 2 + 0.03);
        else if (cab.handlePosition === 'bottom') hy = localCenterY - ph_m / 2 + Math.max(0.045, len_m / 2 + 0.03);
        hGroup.rotation.y = Math.PI / 2;
        hGroup.position.set(localCenterX + pw_m / 2, hy, frontZ - pd_m / 2 + 0.032);
        parent.add(hGroup);
        return;
      }

      if (role === 'door_top_lift') {
        const hy = localCenterY - ph_m / 2 + 0.034;
        const hGroup = buildSingleHandleGroup();
        hGroup.position.set(localCenterX, hy, frontZ + pd_m / 2);
        parent.add(hGroup);
        return;
      }

      if (role === 'drawer') {
        const hy = localCenterY + ph_m / 2 - 0.035;
        const xOffsets =
          handleCountPerFront === 2
            ? [localCenterX - pw_m * 0.25, localCenterX + pw_m * 0.25]
            : [localCenterX];
        for (const hx of xOffsets) {
          const hGroup = buildSingleHandleGroup();
          hGroup.position.set(hx, hy, frontZ + pd_m / 2);
          parent.add(hGroup);
        }
        return;
      }

      let hx = localCenterX;
      let hy = localCenterY;
      if (role === 'door_left' || role === 'top_door_left') {
        hx = localCenterX + pw_m / 2 - 0.032;
      } else if (role === 'door_right' || role === 'top_door_right' || role === 'corner_door_x') {
        hx = localCenterX - pw_m / 2 + 0.032;
      }
      if (cab.handlePosition === 'top') hy = localCenterY + ph_m / 2 - Math.max(0.045, len_m / 2 + 0.03);
      else if (cab.handlePosition === 'bottom') hy = localCenterY - ph_m / 2 + Math.max(0.045, len_m / 2 + 0.03);

      const hGroup = buildSingleHandleGroup();
      hGroup.position.set(hx, hy, frontZ + pd_m / 2);
      parent.add(hGroup);
    };

    // Group cabinets into horizontal X-columns so multi-cabinet runs spread without colliding
    const sortedCabsByX = [...run.cabinets].sort((a, b) => a.x - b.x);
    const xColumns: { minX: number; maxX: number; cabIds: string[] }[] = [];
    for (const c of sortedCabsByX) {
      const fpC = getCabinetTotalFootprint(c);
      const cMin = c.x;
      const cMax = c.x + fpC.totalWidth;
      const match = xColumns.find(
        (col) => Math.min(col.maxX, cMax) - Math.max(col.minX, cMin) > 20,
      );
      if (match) {
        match.minX = Math.min(match.minX, cMin);
        match.maxX = Math.max(match.maxX, cMax);
        match.cabIds.push(c.id);
      } else {
        xColumns.push({ minX: cMin, maxX: cMax, cabIds: [c.id] });
      }
    }

    // Build cabinets (centered pivot for clean rotation + X/Z/Elevation positioning)
    for (const cab of run.cabinets) {
      const panels = generateCabinetPanels(cab, run, colors, sheetSettings);
      const fp = getCabinetTotalFootprint(cab);
      const isSelected = cab.id === selectedCabinetId && !presentationMode;

      const effDepthMm =
        cab.type === 'corner' || cab.type === 'grocery_corner' || cab.type === 'corner_wall'
          ? (cab.cornerReturnLength ?? 900)
          : cab.depth;
      const centerXMm = fp.totalWidth / 2;
      const centerZMm = effDepthMm / 2;
      const cabZOffsetMm = cab.z ?? cab.islandZ ?? 0;

      const cabPivot = new THREE.Group();
      cabPivot.position.set(
        centerOffsetX + (cab.x + centerXMm) * MM,
        0,
        (cabZOffsetMm + centerZMm) * MM,
      );
      cabPivot.rotation.y = -THREE.MathUtils.degToRad(cab.rotationY ?? 0);
      cabRoot.add(cabPivot);

      // Spread adjacent cabinet columns outward + separate wall cabinets vertically
      const colIdx = Math.max(0, xColumns.findIndex((col) => col.cabIds.includes(cab.id)));
      const colOffsetX =
        xColumns.length > 1 ? (colIdx - (xColumns.length - 1) / 2) * 1.3 : 0;
      const colCabsCount = xColumns[colIdx]?.cabIds.length ?? 1;
      const stackOffsetY =
        colCabsCount > 1 &&
        (cab.type === 'wall' ||
          cab.type === 'corner_wall' ||
          cab.type === 'extractor_top' ||
          cab.elevation >= 850)
          ? 0.42
          : 0;
      if (colOffsetX !== 0 || stackOffsetY !== 0) {
        explodablesRef.current.push({
          mesh: cabPivot,
          basePos: cabPivot.position.clone(),
          explodeDir: new THREE.Vector3(colOffsetX, stackOffsetY, 0),
        });
      }

      const cabGroup = new THREE.Group();
      cabGroup.position.set(-centerXMm * MM, 0, -centerZMm * MM);
      cabPivot.add(cabGroup);

      // Pre-compute cabinet midpoints & part groups for deterministic non-overlapping explode vectors
      const cabCenterXM = centerXMm * MM;
      const cabBotYM = (cab.elevation + fp.kickplateHeight) * MM;
      const cabTopYM = (cab.elevation + fp.kickplateHeight + cab.height) * MM;
      const cabMidYM = (cabBotYM + cabTopYM) / 2;

      // Collision obstacles use actual physical cabinet panels.
      const extFronts = panels.filter((pp) => pp.partKey.startsWith('drawer_front_'));
      const intFronts = panels.filter((pp) => pp.partKey.startsWith('int_drawer_front_'));
      const hasExtDrawers = extFronts.length > 0;
      const extDrawerMidYM =
        extFronts.length > 0
          ? extFronts.reduce((s, pp) => s + (pp.y + pp.h / 2) * MM, 0) / extFronts.length
          : cabMidYM;
      const intDrawerMidYM =
        intFronts.length > 0
          ? intFronts.reduce((s, pp) => s + (pp.y + pp.h / 2) * MM, 0) / intFronts.length
          : cabMidYM;
      const dividerPanels = panels.filter((pp) => pp.partKey.startsWith('divider_'));

      const getPanelExplodeDir = (
        partKey: string,
        category: GeneratedPanel['category'],
        cxM: number,
        cyM: number,
        shelfIdx: number,
        crossIdx: number,
      ): THREE.Vector3 => {
        if (partKey === 'exposed_gable_left') return new THREE.Vector3(-0.74, 0, 0);
        if (partKey === 'exposed_gable_right') return new THREE.Vector3(0.74, 0, 0);
        if (partKey === 'filler_left') return new THREE.Vector3(-0.78, 0, 0.08);
        if (partKey === 'filler_right') return new THREE.Vector3(0.78, 0, 0.08);
        if (partKey === 'gable_left') return new THREE.Vector3(-0.42, 0, 0);
        if (partKey === 'gable_right') return new THREE.Vector3(0.42, 0, 0);
        if (partKey === 'gable_left_front') return new THREE.Vector3(-0.42, 0, 0.26);
        if (partKey === 'blind_mullion') return new THREE.Vector3(0, 0, 0.28);
        if (partKey === 'blind_panel') return new THREE.Vector3((cxM - cabCenterXM) * 0.45, 0, 0.92);
        if (partKey.startsWith('wine_div_')) {
          return new THREE.Vector3((cxM - cabCenterXM) * 0.55, 0, 0.36);
        }
        if (partKey.startsWith('divider_')) {
          const dIdx = Number(partKey.replace('divider_', '')) || 0;
          return new THREE.Vector3((cxM - cabCenterXM) * 0.65, 0, 0.26 + dIdx * 0.1);
        }
        if (partKey === 'desk_ped_divider') {
          return new THREE.Vector3(cab.deskPedestalSide === 'left' ? 0.24 : -0.24, -0.04, 0.18);
        }
        if (partKey === 'int_drawer_hinge_spacer_l') return new THREE.Vector3(-0.26, 0, 0.24);
        if (partKey === 'int_drawer_hinge_spacer_r') return new THREE.Vector3(0.26, 0, 0.24);
        if (partKey === 'int_drawer_side_panel') {
          return new THREE.Vector3(cxM < cabCenterXM ? -0.22 : 0.22, 0, 0.32);
        }
        if (partKey === 'int_drawer_top_divider') {
          return new THREE.Vector3((cxM - cabCenterXM) * 0.45, 0.24, 0.36);
        }
        if (partKey === 'suitcase_divider_shelf') return new THREE.Vector3(0, 0.2, 0.26);
        if (partKey === 'carcass_top' || partKey === 'desk_top' || partKey === 'grocery_top' || partKey === 'corner_top') {
          return new THREE.Vector3(0, 0.38, 0);
        }
        if (partKey.startsWith('top_filler') || partKey === 'corner_top_filler_x') return new THREE.Vector3(0, 0.62, 0.18);
        if (
          partKey === 'top_cleat_front' ||
          partKey === 'sink_rail_front' ||
          partKey === 'extractor_bottom_front' ||
          partKey === 'corner_top_rail_x' ||
          partKey === 'corner_top_rail_z'
        ) {
          return new THREE.Vector3(0, partKey.startsWith('extractor_bottom') ? -0.24 : 0.38, 0.2);
        }
        if (
          partKey === 'top_cleat_back' ||
          partKey === 'sink_rail_back' ||
          partKey === 'extractor_bottom_rear' ||
          partKey === 'corner_top_rail_back'
        ) {
          return new THREE.Vector3(0, partKey.startsWith('extractor_bottom') ? -0.24 : 0.38, -0.22);
        }
        if (partKey === 'worktop_upstand') return new THREE.Vector3(0, 0.88, -0.24);
        if (category === 'worktop') return new THREE.Vector3(0, 0.66, 0);
        if (
          partKey === 'carcass_bottom' ||
          partKey === 'desk_ped_bottom' ||
          partKey === 'grocery_bottom' ||
          partKey === 'corner_bottom'
        ) {
          return new THREE.Vector3(0, -0.24, 0);
        }
        if (partKey === 'fridge_top_bottom') return new THREE.Vector3(0, 0.18, 0.16);
        if (partKey.startsWith('kickplate_front')) {
          return new THREE.Vector3(0, -0.46, 0.34);
        }
        if (partKey.startsWith('plinth_front_rail') || partKey === 'base_platform_front') {
          return new THREE.Vector3(0, -0.56, 0.22);
        }
        if (partKey.startsWith('plinth_back_rail') || partKey === 'base_platform_back') {
          return new THREE.Vector3(0, -0.56, -0.24);
        }
        if (partKey === 'plinth_left_rail') return new THREE.Vector3(-0.34, -0.56, 0);
        if (partKey === 'plinth_right_rail') return new THREE.Vector3(0.34, -0.56, 0);
        if (partKey === 'kickplate_return_l') return new THREE.Vector3(-0.34, -0.46, 0.08);
        if (partKey === 'kickplate_return_r') return new THREE.Vector3(0.34, -0.46, 0.08);
        if (partKey === 'corner_kickplate_z') return new THREE.Vector3(0.28, -0.46, 0);
        if (partKey === 'corner_kickplate_x') return new THREE.Vector3(0, -0.46, 0.28);
        if (partKey.startsWith('plinth_cross_') || partKey.startsWith('base_platform_cross_')) {
          return new THREE.Vector3((cxM - cabCenterXM) * 0.45, -0.66 - (crossIdx % 2) * 0.06, 0);
        }
        if (partKey.startsWith('rear_top_cleat')) return new THREE.Vector3(0, 0.34, -0.44);
        if (partKey.startsWith('rear_bottom_cleat')) return new THREE.Vector3(0, -0.16, -0.44);
        if (partKey === 'wardrobe_anti_rack_cleat') return new THREE.Vector3(0, 0.12, -0.52);
        if (partKey.startsWith('fixed_shelf_cleat_')) {
          return new THREE.Vector3(0, (cyM - cabMidYM) * 0.24 - 0.05, -0.36);
        }
        if (partKey === 'corner_platform_front_z') return new THREE.Vector3(0, -0.54, 0.28);
        if (partKey === 'corner_platform_front_x') return new THREE.Vector3(0.28, -0.54, 0);
        if (partKey === 'corner_platform_back_x') return new THREE.Vector3(0, -0.54, -0.28);
        if (partKey === 'corner_platform_back_z') return new THREE.Vector3(-0.28, -0.54, 0);
        if (partKey === 'corner_platform_cross_l') return new THREE.Vector3(-0.22, -0.66, 0);
        if (partKey === 'corner_platform_cross_r') return new THREE.Vector3(0, -0.66, 0.22);
        if (partKey === 'corner_platform_cross_mid') return new THREE.Vector3(0.18, -0.72, -0.18);
        if (partKey === 'grocery_kickplate_diag') return new THREE.Vector3(0.24, -0.46, 0.24);
        if (category === 'plinth') return new THREE.Vector3(0, -0.56, 0);
        if (category === 'cleat') return new THREE.Vector3(0, 0, -0.42);
        if (category === 'kickplate') return new THREE.Vector3(0, -0.46, 0.2);
        if (partKey === 'island_back_cladding') return new THREE.Vector3(0, 0, -0.95);
        if (partKey === 'desk_modesty_back') return new THREE.Vector3(0, 0, -0.78);
        if (category === 'back') return new THREE.Vector3(0, 0, -0.72);
        if (partKey === 'int_drawer_top_shelf') {
          return new THREE.Vector3((cxM - cabCenterXM) * 0.55, 0.16, 0.48);
        }
        if (category === 'shelf') {
          return new THREE.Vector3(
            (cxM - cabCenterXM) * 0.55,
            (cyM - cabMidYM) * 0.24,
            0.44 + (shelfIdx % 4) * 0.1,
          );
        }
        return new THREE.Vector3(0, 0, 0);
      };

      let shelfCounter = 0;
      let crossCounter = 0;

      // Group animated drawers & track exact box dimensions per animId for authentic runner tracks
      const drawerMeta = new Map<
        string,
        {
          dGrp: THREE.Group;
          motionGrp: THREE.Group;
          label: string;
          minX: number;
          maxX: number;
          minY: number;
          maxY: number;
          minZ: number;
          maxZ: number;
          sideDepthM: number;
          isInternal: boolean;
          collisionProxies: CollisionProxy[];
        }
      >();

      for (const p of panels) {
        addFixedPanelProxies(p, cabGroup, cab.id, fixedCollisionRef.current);
        if (p.category === 'plinth' && !visibility.plinthBox) continue;
        if (p.category === 'kickplate' && !visibility.kickplate) continue;
        if (p.category === 'cleat' && (!visibility.cleats || cab.cleatConfig?.visible === false)) continue;
        if (p.category === 'drawer' && !visibility.drawersRunners) continue;

        const w = p.w * MM;
        const h = p.h * MM;
        const d = p.d * MM;
        const cx = (p.x + p.w / 2) * MM;
        const cy = (p.y + p.h / 2) * MM;
        const cz = (p.z + p.d / 2) * MM;

        const isOuterOpaqueXray =
          xray &&
          (p.category === 'door' ||
            p.partKey === 'gable_left' ||
            p.partKey === 'gable_right' ||
            p.partKey === 'exposed_gable_left' ||
            p.partKey === 'exposed_gable_right');

        const mats = p.isAluminium
          ? getMetalMaterial(p.aluminiumFinish ?? 'brushed')
          : p.isTimber
            ? getTimberMaterial(isOuterOpaqueXray)
            : p.category === 'back' && p.thickness <= 6
              ? getMasoniteMaterials(isOuterOpaqueXray, cab.type === 'wardrobe')
              : p.category === 'worktop'
                ? getWorktopMaterial(p.worktopPatternId, xray)
                : p.lShape || p.polygonShape
                  ? getBoardMaterial(p.colorId, isOuterOpaqueXray, false)
                  : buildBoxMaterials(
                      p.colorId,
                      p.edging,
                      p.orientation,
                      p.verticalFaceAxis,
                      p.w,
                      p.h,
                      p.d,
                      isOuterOpaqueXray,
                    );

        const finishTexture = boardTextureSize(p.colorId);
        const buildDoorNode = (): THREE.Object3D => {
          const style = p.doorStyle ?? 'solid_wood';
          if (style === 'solid_wood') {
            const boxGeo = createTexturedPanelBox(w, h, d, p, finishTexture, grainScale);
            const m = new THREE.Mesh(boxGeo, mats);
            m.castShadow = !isOuterOpaqueXray;
            m.receiveShadow = true;
            attachBoardSeam(m, boxGeo, isOuterOpaqueXray);
            return m;
          }
          const doorGrp = new THREE.Group();
          const isAlu = style === 'alu_tinted_glass';
          const stileW = isAlu ? Math.min(0.028, w * 0.16) : Math.min(0.058, w * 0.22);
          const frameMat = isAlu ? getMetalMaterial('black') : mats;
          const glassMat = getGlassMaterial(style === 'wood_clear_glass' ? 'clear' : 'tinted');

          const parts: [number, number, number, number, number][] = [
            [-w / 2 + stileW / 2, 0, stileW, h, d],
            [w / 2 - stileW / 2, 0, stileW, h, d],
            [0, h / 2 - stileW / 2, Math.max(0.01, w - 2 * stileW), stileW, d],
            [0, -h / 2 + stileW / 2, Math.max(0.01, w - 2 * stileW), stileW, d],
          ];
          for (const [px, py, bw, bh, bd] of parts) {
            const barGeo = isAlu ? new THREE.BoxGeometry(bw, bh, bd) : createTexturedPanelBox(bw, bh, bd, p, finishTexture, grainScale, [px, py, 0]);
            const bar = new THREE.Mesh(barGeo, frameMat);
            bar.position.set(px, py, 0);
            bar.castShadow = !isOuterOpaqueXray;
            bar.receiveShadow = true;
            attachBoardSeam(bar, barGeo, isOuterOpaqueXray);
            doorGrp.add(bar);
          }
          const glass = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(0.02, w - 2 * stileW + 0.004), Math.max(0.02, h - 2 * stileW + 0.004), 0.006),
            glassMat,
          );
          glass.receiveShadow = true;
          doorGrp.add(glass);
          return doorGrp;
        };

        let geo: THREE.BufferGeometry;
        if (p.lShape) {
          const tw = p.lShape.totalW * MM;
          const tdL = p.lShape.totalD * MM;
          const wd = p.lShape.wingDepth * MM;
          const ww = (p.lShape.wingWidth ?? p.lShape.wingDepth) * MM;
          const shape = new THREE.Shape();
          shape.moveTo(0, 0);
          shape.lineTo(tw, 0);
          shape.lineTo(tw, wd);
          shape.lineTo(ww, wd);
          shape.lineTo(ww, tdL);
          shape.lineTo(0, tdL);
          shape.closePath();
          geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
        } else if (p.polygonShape && p.polygonShape.length >= 3) {
          const shape = new THREE.Shape();
          p.polygonShape.forEach(([px, pz], idx) => {
            if (idx === 0) shape.moveTo(px * MM, pz * MM);
            else shape.lineTo(px * MM, pz * MM);
          });
          shape.closePath();
          geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
        } else {
          geo = createTexturedPanelBox(w, h, d, p, finishTexture, grainScale);
        }

        if (p.lShape || p.polygonShape) {
          if (p.lShape || (p.polygonShape && p.polygonShape.length >= 3)) {
            applyPanelGrainMapping(geo, p, finishTexture, grainScale, 'corner');
          }
          const mesh = new THREE.Mesh(geo, mats);
          mesh.castShadow = !isOuterOpaqueXray;
          mesh.receiveShadow = true;
          attachBoardSeam(mesh, geo, isOuterOpaqueXray);
          mesh.userData.cabinetId = cab.id;
          mesh.rotation.x = Math.PI / 2;
          mesh.position.set(p.x * MM, (p.y + p.h) * MM, p.z * MM);
          clickableMeshes.push(mesh);
          cabGroup.add(mesh);
          const sIdx = Number(p.partKey.split('_').pop()) || 0;
          const lExpDir =
            p.category === 'shelf'
              ? new THREE.Vector3(0.38 + sIdx * 0.08, 0.06 + sIdx * 0.14, 0.38 + sIdx * 0.08)
              : getPanelExplodeDir(p.partKey, p.category, cx, cy, shelfCounter, crossCounter);
          explodablesRef.current.push({
            mesh,
            basePos: mesh.position.clone(),
            explodeDir: lExpDir,
          });
          if (p.grooveSpec?.enabled && !isOuterOpaqueXray) {
            const { grooveWidth: gw, grooveSetback: gs } = p.grooveSpec;
            const gwM = Math.max(0.002, gw * MM);
            const stripW = Math.max(0.02, (cab.width - 2 * cab.materials.carcassThickness) * MM);
            const gMesh = new THREE.Mesh(
              new THREE.BoxGeometry(stripW, 0.0018, gwM),
              getGrooveChannelMaterial(),
            );
            gMesh.position.set(
              (p.x + cab.width / 2) * MM,
              (p.y + p.h) * MM + 0.0005,
              (p.z + gs + gw / 2) * MM,
            );
            cabGroup.add(gMesh);
            explodablesRef.current.push({
              mesh: gMesh,
              basePos: gMesh.position.clone(),
              explodeDir: lExpDir,
            });
          }
          continue;
        }

        if (
          p.animRole === 'door_left' ||
          p.animRole === 'door_right' ||
          p.animRole === 'door_top_lift' ||
          p.animRole === 'top_door_left' ||
          p.animRole === 'top_door_right' ||
          p.animRole === 'corner_door_z' ||
          p.animRole === 'corner_door_x'
        ) {
          geo.dispose();
          const animKey = `${cab.id}__${p.animId}`;
          const pivotX = (p.pivotX ?? p.x) * MM;
          const pivotY = (p.pivotY ?? p.y + p.h / 2) * MM;
          const pivotZ = (p.pivotZ ?? p.z + p.d / 2) * MM;

          // Carcass-mounted Explode group (doorPivot) + inner hingeMotionGroup for 4-bar throw & angle
          const doorPivot = new THREE.Group();
          const hingeMotionGroup = new THREE.Group();
          doorPivot.add(hingeMotionGroup);

          const doorVisual = buildDoorNode();
          doorVisual.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              child.userData.cabinetId = cab.id;
              child.userData.animKey = animKey;
              clickableMeshes.push(child);
            }
          });

          const gapM = Math.max(0.001, (cab.doorGap ?? 2) * MM);
          let localCX = cx - pivotX;
          const localCY = p.doorAngleY !== undefined ? 0 : cy - pivotY;
          let localCZ = cz - pivotZ;
          if (p.doorAngleY !== undefined) {
            localCX = p.animRole === 'door_left' ? w / 2 + gapM : -(w / 2 + gapM);
            localCZ = -d / 2;
          }
          doorVisual.position.set(localCX, localCY, localCZ);
          hingeMotionGroup.add(doorVisual);

          if (visibility.handles && p.hasHandle !== false) {
            addHandleToGroup(
              hingeMotionGroup,
              cab,
              p.partKey,
              w,
              h,
              d,
              p.animRole,
              localCX,
              localCY,
              localCZ,
            );
          }

          // Each moving front has its own true oriented box. Include the
          // protruding handle meshes, but not the concealed hinge mechanism.
          const collisionProxies = [
            collisionProxy(doorVisual, cab.id, [0,0,0], [w,h,d]),
          ];
          for (const child of hingeMotionGroup.children) {
            if (child !== doorVisual) addMeshCollisionProxies(child,cab.id,collisionProxies);
          }
          const collisionRadiusM = (p.animRole === 'door_top_lift'
            ? Math.hypot(Math.abs(localCY)+h/2, Math.abs(localCZ)+d/2)
            : Math.hypot(Math.abs(localCX)+w/2, Math.abs(localCZ)+d/2)) + 0.12;
          const isTopLiftDoor = p.animRole === 'door_top_lift';
          const rotSign =
            p.animRole === 'door_left' ||
            p.animRole === 'top_door_left' ||
            p.animRole === 'corner_door_z'
              ? -1
              : 1;
          const isZDoor = p.animRole === 'corner_door_z';
          const outX = isZDoor ? 1 : 0;
          const outZ = isZDoor ? 0 : 1;
          const sideX = isZDoor ? 0 : 1;
          const sideZ = isZDoor ? -1 : 0;
          const hingeSign =
            p.animRole === 'door_left' ||
            p.animRole === 'top_door_left' ||
            p.animRole === 'corner_door_z'
              ? -1
              : 1;

          const hingeType: HingeHardwareType = isTopLiftDoor
            ? 'gas_lift_top'
            : (cab.hingeType ?? 'soft_close_110');
          const maxAngleDeg = isTopLiftDoor
            ? 98
            : hingeType === 'corner_165'
              ? p.doorAngleY !== undefined
                ? 130
                : 165
              : hingeType === 'push_tip_on'
                ? 108
                : 110;
          const maxAngleRad = THREE.MathUtils.degToRad(maxAngleDeg);
          const maxThrowZ = hingeType === 'corner_165' ? 0.014 : 0.004;
          const maxClearX = hingeType === 'corner_165' ? 0.006 : 0.002;
          // The special angled door carrier may already put its axis on its
          // front face (extent zero). Use actual local panel coordinates.
          const hingeFrontExtentM = Math.max(0, isZDoor ? localCX + w/2 : localCZ + d/2);
          const hingeLinks: THREE.Mesh[] = [];

          // Render pneumatic telescopic gas struts for down-to-top lift doors
          if (visibility.hinges && isTopLiftDoor) {
            const damperMat = getHardwarePlasticMaterial('damper');
            const rodMat = getMetalMaterial('chrome');
            const tcM = cab.materials.carcassThickness * MM;
            const innerLeftX = p.x * MM + tcM + 0.012;
            const innerRightX = (p.x + p.w) * MM - tcM - 0.012;
            const strutBottomY = Math.max((p.y + 0.25 * p.h) * MM, pivotY - h * 0.72);
            const strutTopY = pivotY - 0.04;
            const strutRearZ = Math.max(0.06, p.z * MM - Math.min(0.18, cab.depth * MM * 0.45));
            const strutFrontZ = p.z * MM - 0.016;

            for (const sx of [innerLeftX, innerRightX]) {
              const sSideKey = sx < cabCenterXM ? 'gable_left' : 'gable_right';
              const sExp = getPanelExplodeDir(sSideKey, 'carcass', sx, strutTopY, 0, 0);
              const cylGrp = new THREE.Group();
              const dx = 0;
              const dy = strutTopY - strutBottomY;
              const dz = strutFrontZ - strutRearZ;
              const totalLen = Math.hypot(dx, dy, dz);
              const bodyCyl = new THREE.Mesh(
                new THREE.CylinderGeometry(0.009, 0.009, totalLen * 0.56, 10),
                damperMat,
              );
              bodyCyl.position.y = -totalLen * 0.22;
              const pistonRod = new THREE.Mesh(
                new THREE.CylinderGeometry(0.0045, 0.0045, totalLen * 0.5, 10),
                rodMat,
              );
              pistonRod.position.y = totalLen * 0.22;
              cylGrp.add(bodyCyl, pistonRod);
              cylGrp.position.set(sx, (strutBottomY + strutTopY) / 2, (strutRearZ + strutFrontZ) / 2);
              cylGrp.rotation.x = Math.atan2(dz, dy);
              cabGroup.add(cylGrp);
              explodablesRef.current.push({
                mesh: cylGrp,
                basePos: cylGrp.position.clone(),
                explodeDir: sExp,
              });
            }
          }

          // Render realistic multi-part concealed hinge (door cup + arm + stationary carcass cruciform plate)
          if (visibility.hinges && !isTopLiftDoor && p.hingeYs && p.hingeYs.length > 0 && p.doorAngleY === undefined) {
            const steelMat = getMetalMaterial('brushed_nickel');
            const damperMat = getHardwarePlasticMaterial('damper');
            const hX = localCX + (isZDoor ? -w / 2 - 0.005 : hingeSign * (w / 2 - 0.022));
            const hZ = localCZ + (isZDoor ? d / 2 - 0.022 : -d / 2 - 0.005);

            for (const hyMm of p.hingeYs) {
              const localHY = hyMm * MM - pivotY;

              if (isZDoor) {
                const cup = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.017, 0.017, 0.008, 14),
                  steelMat,
                );
                cup.rotation.z = Math.PI / 2;
                cup.position.set(hX, localHY, hZ);
                const arm = new THREE.Mesh(
                  new THREE.BoxGeometry(0.024, 0.014, 0.016),
                  steelMat,
                );
                arm.position.set(hX - 0.012, localHY, hZ);
                hingeMotionGroup.add(cup, arm);

                const tcM = cab.materials.carcassThickness * MM;
                const plate = new THREE.Mesh(
                  new THREE.BoxGeometry(0.028, 0.036, 0.004),
                  steelMat,
                );
                plate.position.set(
                  pivotX - w / 2 - 0.022,
                  hyMm * MM,
                  pivotZ + (cab.doorGap ?? 2) * MM - tcM - 0.002,
                );
                cabGroup.add(plate);
                explodablesRef.current.push({
                  mesh: plate,
                  basePos: plate.position.clone(),
                  explodeDir: getPanelExplodeDir('gable_left_front', 'carcass', pivotX, hyMm * MM, 0, 0),
                });
              } else {
                // 35mm Euro cup recessed into inner door face
                const cup = new THREE.Mesh(
                  new THREE.CylinderGeometry(0.0175, 0.0175, 0.008, 16),
                  steelMat,
                );
                cup.rotation.x = Math.PI / 2;
                cup.position.set(hX, localHY, hZ);
                hingeMotionGroup.add(cup);

                // Hinge crank arm
                const armLen = hingeType === 'corner_165' ? 0.034 : 0.026;
                const arm = new THREE.Mesh(
                  new THREE.BoxGeometry(0.016, 0.014, armLen),
                  steelMat,
                );
                arm.position.set(hX + hingeSign * 0.011, localHY, hZ - armLen / 2 + 0.002);
                hingeMotionGroup.add(arm);

                if (hingeType === 'soft_close_110') {
                  // Hydraulic soft-close piston integrated beside hinge arm
                  const piston = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.0038, 0.0038, 0.024, 10),
                    damperMat,
                  );
                  piston.rotation.x = Math.PI / 2;
                  piston.position.set(hX + hingeSign * 0.011, localHY + 0.009, hZ - 0.014);
                  hingeMotionGroup.add(piston);
                } else if (hingeType === 'corner_165') {
                  // Articulated double scissor link rotating at 50% door angle
                  const link = new THREE.Mesh(
                    new THREE.BoxGeometry(0.012, 0.026, 0.024),
                    steelMat,
                  );
                  link.position.set(hingeSign * 0.006, localHY, -0.018);
                  doorPivot.add(link);
                  hingeLinks.push(link);
                }

                // Stationary cruciform mounting plate fastened flush on inner gable / divider face
                const tcM = cab.materials.carcassThickness * MM;
                const boxStartXM = fp.leftOffset * MM;
                const boxEndXM = boxStartXM + cab.width * MM;
                const isOuterSideHinge =
                  (hingeSign < 0 && Math.abs(pivotX - boxStartXM) <= tcM + 0.01) ||
                  (hingeSign > 0 && Math.abs(pivotX - boxEndXM) <= tcM + 0.01);
                const plateX = isOuterSideHinge
                  ? cab.doorMount === 'inset'
                    ? pivotX + (hingeSign < 0 ? -(gapM - 0.002) : gapM - 0.002)
                    : pivotX + (hingeSign < 0 ? tcM - gapM / 2 + 0.002 : -(tcM - gapM / 2 + 0.002))
                  : pivotX + (hingeSign < 0 ? 0.008 : -0.008);
                const plate = new THREE.Mesh(
                  new THREE.BoxGeometry(0.004, 0.038, 0.028),
                  steelMat,
                );
                plate.position.set(
                  plateX,
                  hyMm * MM,
                  pivotZ - d / 2 - 0.028,
                );
                cabGroup.add(plate);

                // Keep mounting plate attached to its supporting gable or divider when exploding
                let mountExpDir: THREE.Vector3;
                if (isOuterSideHinge) {
                  mountExpDir = getPanelExplodeDir(
                    hingeSign < 0 ? 'gable_left' : 'gable_right',
                    'carcass',
                    plateX,
                    hyMm * MM,
                    0,
                    0,
                  );
                } else {
                  const nearestDiv = [...dividerPanels].sort(
                    (a, b) =>
                      Math.abs((a.x + a.w / 2) * MM - pivotX) -
                      Math.abs((b.x + b.w / 2) * MM - pivotX),
                  )[0];
                  mountExpDir = nearestDiv
                    ? getPanelExplodeDir(
                        nearestDiv.partKey,
                        'carcass',
                        (nearestDiv.x + nearestDiv.w / 2) * MM,
                        (nearestDiv.y + nearestDiv.h / 2) * MM,
                        0,
                        0,
                      )
                    : new THREE.Vector3(0, 0, 0.26);
                }
                explodablesRef.current.push({
                  mesh: plate,
                  basePos: plate.position.clone(),
                  explodeDir: mountExpDir,
                });
              }
            }

            // Tip-On push-to-open plunger on opposite opening gable
            if (hingeType === 'push_tip_on' && !isZDoor) {
              const latchMat = getHardwarePlasticMaterial('damper');
              const plunger = new THREE.Mesh(
                new THREE.CylinderGeometry(0.005, 0.005, 0.044, 10),
                latchMat,
              );
              plunger.rotation.x = Math.PI / 2;
              const openEdgeX = hingeSign < 0 ? (p.x + p.w) * MM - 0.018 : p.x * MM + 0.018;
              plunger.position.set(openEdgeX, pivotY, p.z * MM - 0.022);
              cabGroup.add(plunger);
              const boxStartXM = fp.leftOffset * MM;
              const boxEndXM = boxStartXM + cab.width * MM;
              const oppKey =
                Math.abs(openEdgeX - boxStartXM) < 0.06
                  ? 'gable_left'
                  : Math.abs(openEdgeX - boxEndXM) < 0.06
                    ? 'gable_right'
                    : [...dividerPanels].sort(
                        (a, b) =>
                          Math.abs((a.x + a.w / 2) * MM - openEdgeX) -
                          Math.abs((b.x + b.w / 2) * MM - openEdgeX),
                      )[0]?.partKey ?? 'gable_right';
              explodablesRef.current.push({
                mesh: plunger,
                basePos: plunger.position.clone(),
                explodeDir: getPanelExplodeDir(oppKey, 'carcass', openEdgeX, pivotY, 0, 0),
              });
            }
          }

          const openState = prevOpenMap.get(animKey) ?? (allOpenRef.current ? 1 : 0);
          const animEntry: AnimatedPartEntry = {
            key: animKey,
            role: p.animRole,
            cabinetId: cab.id,
            label: p.name,
            hingeType,
            runnerType: cab.runnerType ?? 'ball_bearing_full',
            cornerDoorOrder: p.cornerDoorOrder,
            group: doorPivot,
            motionGroup: hingeMotionGroup,
            targetOpen: openState,
            // Rebuilds must start at a safe closed pose, then replay desired
            // opening through the collision sweep rather than teleport open.
            currentOpen: 0,
            pressPhase: 0,
            bouncePhase: 0,
            baseZ: pivotZ,
            rotSign,
            hingeSign,
            outX,
            outZ,
            sideX,
            sideZ,
            maxAngleRad,
            maxThrowZ,
            maxClearX,
            hingeFrontExtentM,
            drawerTravelM: 0,
            hingeLinks: hingeLinks.length > 0 ? hingeLinks : undefined,
            collisionProxies,
            collisionRadiusM,
          };
          applyDoorTransform(animEntry, 0, 0);
          doorPivot.visible = !inspectInsideRef.current;
          animatedPartsRef.current.push(animEntry);

          if (p.doorAngleY !== undefined) {
            const angleCarrier = new THREE.Group();
            angleCarrier.position.set(pivotX, pivotY, pivotZ);
            angleCarrier.rotation.y = p.doorAngleY;
            angleCarrier.add(doorPivot);
            cabGroup.add(angleCarrier);
            explodablesRef.current.push({
              mesh: angleCarrier,
              basePos: angleCarrier.position.clone(),
              explodeDir: new THREE.Vector3(0.65, 0, 0.65),
            });
          } else {
            doorPivot.position.set(pivotX, pivotY, pivotZ);
            cabGroup.add(doorPivot);
            const isTopDoor =
              p.animRole === 'top_door_left' || p.animRole === 'top_door_right';
            const doorExpDir =
              p.animRole === 'corner_door_z'
                ? new THREE.Vector3(0.95, 0, 0.22)
                : p.animRole === 'corner_door_x'
                  ? new THREE.Vector3(0.22, 0, 0.95)
                  : new THREE.Vector3(
                      (cx - cabCenterXM) * 0.38 + hingeSign * 0.24,
                      isTopDoor ? 0.38 : hasExtDrawers ? 0.1 : 0,
                      isTopDoor ? 1.02 : hasExtDrawers ? 1.24 : 1.05,
                    );
            explodablesRef.current.push({
              mesh: doorPivot,
              basePos: doorPivot.position.clone(),
              explodeDir: doorExpDir,
            });
          }
        } else if (p.doorAngleY !== undefined) {
          // Static angled panel (e.g. Grocery Corner angled kickplate or top filler)
          const mesh = new THREE.Mesh(geo, mats);
          mesh.castShadow = !isOuterOpaqueXray;
          mesh.receiveShadow = true;
          attachBoardSeam(mesh, geo, isOuterOpaqueXray);
          mesh.userData.cabinetId = cab.id;
          const carrier = new THREE.Group();
          carrier.position.set((p.pivotX ?? p.x) * MM, (p.pivotY ?? p.y + p.h / 2) * MM, (p.pivotZ ?? p.z) * MM);
          carrier.rotation.y = p.doorAngleY;
          mesh.position.set(w / 2, 0, -d / 2);
          clickableMeshes.push(mesh);
          carrier.add(mesh);
          cabGroup.add(carrier);
          const staticProxy = meshCollisionProxy(mesh,cab.id,
            p.category === 'filler' || p.category === 'worktop' ||
            p.category === 'door' || p.partKey.startsWith('exposed_gable'));
          if (staticProxy) fixedCollisionRef.current.push(staticProxy);
          explodablesRef.current.push({
            mesh: carrier,
            basePos: carrier.position.clone(),
            explodeDir:
              p.partKey === 'top_filler'
                ? new THREE.Vector3(0.2, 0.56, 0.2)
                : new THREE.Vector3(0.24, -0.52, 0.24),
          });
        } else if (p.animRole === 'drawer' && p.animId) {
          const animKey = `${cab.id}__${p.animId}`;
          let meta = drawerMeta.get(animKey);
          if (!meta) {
            const dGrp = new THREE.Group();
            const motionGrp = new THREE.Group();
            dGrp.add(motionGrp);
            cabGroup.add(dGrp);
            meta = {
              dGrp,
              motionGrp,
              label: p.name,
              minX: Infinity,
              maxX: -Infinity,
              minY: Infinity,
              maxY: -Infinity,
              minZ: Infinity,
              maxZ: -Infinity,
              sideDepthM: 0.42,
              isInternal: p.partKey.startsWith('int_drawer_'),
              collisionProxies: [],
            };
            drawerMeta.set(animKey, meta);
          }

          if (p.partKey.startsWith('drawer_front_') || p.partKey.startsWith('int_drawer_front_')) {
            meta.label = p.name;
          }
          if (!p.partKey.startsWith('drawer_front_') && !p.partKey.startsWith('int_drawer_front_')) {
            meta.minX = Math.min(meta.minX, p.x * MM);
            meta.maxX = Math.max(meta.maxX, (p.x + p.w) * MM);
            meta.minY = Math.min(meta.minY, p.y * MM);
            meta.maxY = Math.max(meta.maxY, (p.y + p.h) * MM);
            meta.minZ = Math.min(meta.minZ, p.z * MM);
            meta.maxZ = Math.max(meta.maxZ, (p.z + p.d) * MM);
          }
          if (p.partKey.includes('_side_') || p.partKey.startsWith('int_drawer_l_')) {
            meta.sideDepthM = p.d * MM;
          }

          const isInternalFront = p.partKey.startsWith('int_drawer_front_');
          let drawerMesh: THREE.Mesh;
          if (isInternalFront) {
            geo.dispose();
            const gw = Math.min(w * 0.44, 0.14);
            const gh = Math.min(h * 0.24, 0.024);
            const r = Math.min(gw * 0.22, gh * 0.72, 0.009);
            const shape = new THREE.Shape();
            shape.moveTo(-w / 2, -h / 2);
            shape.lineTo(w / 2, -h / 2);
            shape.lineTo(w / 2, h / 2);
            shape.lineTo(gw / 2 + r, h / 2);
            shape.quadraticCurveTo(gw / 2, h / 2, gw / 2, h / 2 - r);
            shape.lineTo(gw / 2, h / 2 - gh + r);
            shape.quadraticCurveTo(gw / 2, h / 2 - gh, gw / 2 - r, h / 2 - gh);
            shape.lineTo(-gw / 2 + r, h / 2 - gh);
            shape.quadraticCurveTo(-gw / 2, h / 2 - gh, -gw / 2, h / 2 - gh + r);
            shape.lineTo(-gw / 2, h / 2 - r);
            shape.quadraticCurveTo(-gw / 2, h / 2, -gw / 2 - r, h / 2);
            shape.lineTo(-w / 2, h / 2);
            shape.closePath();

            const grooveGeo = new THREE.ExtrudeGeometry(shape, {
              depth: d,
              bevelEnabled: false,
              curveSegments: 8,
            });
            grooveGeo.translate(0, 0, -d / 2);
            applyPanelGrainMapping(grooveGeo, p, finishTexture, grainScale);
            const faceMat = getBoardMaterial(p.colorId, isOuterOpaqueXray, false);
            const edgeMat = getBoardMaterial(
              p.edging.colorId || p.colorId,
              isOuterOpaqueXray,
              true,
            );
            drawerMesh = new THREE.Mesh(grooveGeo, [faceMat, edgeMat]);
          } else {
            drawerMesh = new THREE.Mesh(geo, mats);
          }

          drawerMesh.castShadow = !isOuterOpaqueXray;
          drawerMesh.receiveShadow = true;
          attachBoardSeam(drawerMesh, drawerMesh.geometry, isOuterOpaqueXray);
          drawerMesh.userData.cabinetId = cab.id;
          drawerMesh.userData.animKey = animKey;
          clickableMeshes.push(drawerMesh);

          // Separate every individual drawer board (front + handle, left/right sides, back, bottom)
          const isDrawerFront =
            p.partKey.startsWith('drawer_front_') || p.partKey.startsWith('int_drawer_front_');
          if (isDrawerFront) {
            const frontGrp = new THREE.Group();
            frontGrp.position.set(cx, cy, cz);
            drawerMesh.position.set(0, 0, 0);
            frontGrp.add(drawerMesh);
            if (visibility.handles && p.partKey.startsWith('drawer_front_')) {
              addHandleToGroup(frontGrp, cab, p.partKey, w, h, d, 'drawer', 0, 0, 0);
            }
            meta.motionGrp.add(frontGrp);
            // Drawer fronts and handles also block doors when extended.
            addMeshCollisionProxies(frontGrp,cab.id,meta.collisionProxies);
            explodablesRef.current.push({
              mesh: frontGrp,
              basePos: frontGrp.position.clone(),
              explodeDir: new THREE.Vector3(0, 0, 0.28),
            });
          } else {
            drawerMesh.position.set(cx, cy, cz);
            meta.motionGrp.add(drawerMesh);
            const drawerProxy = meshCollisionProxy(drawerMesh,cab.id);
            if (drawerProxy) meta.collisionProxies.push(drawerProxy);
            const subExpDir =
              p.partKey.includes('_side_l_') || p.partKey.startsWith('int_drawer_l_')
                ? new THREE.Vector3(-0.2, 0, 0)
                : p.partKey.includes('_side_r_') || p.partKey.startsWith('int_drawer_r_')
                  ? new THREE.Vector3(0.2, 0, 0)
                  : p.partKey.includes('_back_') || p.partKey.startsWith('int_drawer_back_')
                    ? new THREE.Vector3(0, 0, -0.2)
                    : new THREE.Vector3(0, -0.16, 0);
            explodablesRef.current.push({
              mesh: drawerMesh,
              basePos: drawerMesh.position.clone(),
              explodeDir: subExpDir,
            });
          }
        } else {
          const mesh = new THREE.Mesh(geo, mats);
          mesh.castShadow = !isOuterOpaqueXray;
          mesh.receiveShadow = true;
          attachBoardSeam(mesh, geo, isOuterOpaqueXray);
          mesh.userData.cabinetId = cab.id;
          mesh.position.set(cx, cy, cz);
          clickableMeshes.push(mesh);
          cabGroup.add(mesh);

          // Highlight split joint seams cleanly when continuous panels exceed sheet length
          if (
            p.sectionTotal &&
            p.sectionTotal > 1 &&
            (p.sectionIndex ?? 0) < p.sectionTotal - 1
          ) {
            const seamMarker = new THREE.Mesh(
              new THREE.BoxGeometry(0.004, h + 0.002, d + 0.003),
              new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
            );
            seamMarker.position.set(w / 2, 0, 0);
            seamMarker.raycast = () => {};
            mesh.add(seamMarker);
          }

          // Exploded vector per structural panel (add gentle X separation if a continuous span was split into sections)
          const rawExpDir = getPanelExplodeDir(
            p.partKey,
            p.category,
            cx,
            cy,
            shelfCounter,
            crossCounter,
          );
          const sectionSpreadX =
            p.sectionTotal && p.sectionTotal > 1 && p.sectionIndex !== undefined
              ? (p.sectionIndex - (p.sectionTotal + 1) / 2) * 0.16
              : 0;
          const expDir =
            sectionSpreadX !== 0
              ? new THREE.Vector3(rawExpDir.x + sectionSpreadX, rawExpDir.y, rawExpDir.z)
              : rawExpDir;
          if (p.category === 'shelf' && p.partKey !== 'int_drawer_top_shelf') {
            shelfCounter++;
          }
          if (p.partKey.startsWith('plinth_cross_') || p.partKey.startsWith('base_platform_cross_')) {
            crossCounter++;
          }

          // Render Postform Bullnose edge highlight & Stainless Inset Sink Cutout on main worktops
          if (p.category === 'worktop' && p.partKey === 'worktop_main') {
            if (p.worktopProfile === 'bullnose_32' || p.worktopProfile === 'bullnose_30') {
              const bull = new THREE.Mesh(
                new THREE.CylinderGeometry(h / 2, h / 2, w, 14),
                mats,
              );
              bull.rotation.z = Math.PI / 2;
              bull.position.set(cx, cy, cz + d / 2);
              bull.castShadow = true;
              bull.receiveShadow = true;
              cabGroup.add(bull);
              explodablesRef.current.push({
                mesh: bull,
                basePos: bull.position.clone(),
                explodeDir: expDir,
              });
            }
            if (p.hasSinkCutout) {
              const steelMat = getMetalMaterial('chrome');
              const basinMat = new THREE.MeshStandardMaterial({
                color: 0x3b4048,
                metalness: 0.72,
                roughness: 0.28,
              });
              const sinkX = cab.type === 'sink' ? (fp.totalWidth / 2) * MM : cx;
              const sinkW = Math.min(0.62, Math.max(0.38, w * 0.45));
              const sinkD = Math.min(0.44, d * 0.68);
              const sinkTopY = cy + h / 2 + 0.002;
              const rim = new THREE.Mesh(
                new THREE.BoxGeometry(sinkW, 0.005, sinkD),
                steelMat,
              );
              rim.position.set(sinkX, sinkTopY, cz + 0.02);
              const bowl = new THREE.Mesh(
                new THREE.BoxGeometry(sinkW - 0.06, 0.008, sinkD - 0.08),
                basinMat,
              );
              bowl.position.set(sinkX, sinkTopY + 0.002, cz + 0.02);
              const spoutBase = new THREE.Mesh(
                new THREE.CylinderGeometry(0.016, 0.02, 0.14, 12),
                steelMat,
              );
              spoutBase.position.set(sinkX, sinkTopY + 0.07, cz - sinkD / 2 + 0.04);
              const spoutArc = new THREE.Mesh(
                new THREE.CylinderGeometry(0.01, 0.01, 0.13, 10),
                steelMat,
              );
              spoutArc.rotation.x = Math.PI / 2.3;
              spoutArc.position.set(sinkX, sinkTopY + 0.15, cz - sinkD / 2 + 0.09);
              cabGroup.add(rim, bowl, spoutBase, spoutArc);
              for (const sinkPart of [rim, bowl, spoutBase, spoutArc]) {
                explodablesRef.current.push({
                  mesh: sinkPart,
                  basePos: sinkPart.position.clone(),
                  explodeDir: expDir,
                });
              }
            }
            if (p.hasHobCutout) {
              const glassHobMat = new THREE.MeshStandardMaterial({
                color: 0x111216,
                roughness: 0.14,
                metalness: 0.35,
              });
              const burnerRingMat = new THREE.MeshStandardMaterial({
                color: 0x3b3f46,
                roughness: 0.42,
                metalness: 0.72,
              });
              const hobUnit = run.cabinets.find(
                (rc) =>
                  rc.type === 'oven_hob' &&
                  rc.x >= cab.x - 20 &&
                  rc.x <= cab.x + (p.w - 40),
              );
              const hobX = hobUnit
                ? ((hobUnit.x - cab.x) + getCabinetTotalFootprint(hobUnit).totalWidth / 2) * MM
                : cx;
              const hobW = Math.min(0.6, Math.max(0.42, (hobUnit?.width ?? 600) * MM * 0.85));
              const hobD = Math.min(0.51, d * 0.78);
              const hobTopY = cy + h / 2 + 0.003;
              const hobPlate = new THREE.Mesh(
                new THREE.BoxGeometry(hobW, 0.006, hobD),
                glassHobMat,
              );
              hobPlate.position.set(hobX, hobTopY, cz + 0.015);
              cabGroup.add(hobPlate);
              explodablesRef.current.push({
                mesh: hobPlate,
                basePos: hobPlate.position.clone(),
                explodeDir: expDir,
              });
              const ringOffsets: [number, number, number][] = [
                [-hobW * 0.25, -hobD * 0.22, 0.075],
                [hobW * 0.25, -hobD * 0.22, 0.062],
                [-hobW * 0.25, hobD * 0.2, 0.065],
                [hobW * 0.25, hobD * 0.2, 0.088],
              ];
              for (const [ox, oz, rRad] of ringOffsets) {
                const ring = new THREE.Mesh(
                  new THREE.TorusGeometry(rRad, 0.004, 8, 22),
                  burnerRingMat,
                );
                ring.rotation.x = Math.PI / 2;
                ring.position.set(hobX + ox, hobTopY + 0.004, cz + 0.015 + oz);
                cabGroup.add(ring);
                explodablesRef.current.push({
                  mesh: ring,
                  basePos: ring.position.clone(),
                  explodeDir: expDir,
                });
              }
            }
          }

          explodablesRef.current.push({
            mesh,
            basePos: mesh.position.clone(),
            explodeDir: expDir,
          });

          // Render visible rear groove dado channel along inner board face
          if (p.grooveSpec?.enabled && !isOuterOpaqueXray) {
            const { grooveWidth: gw, grooveSetback: gs } = p.grooveSpec;
            const gwM = Math.max(0.002, gw * MM);
            const gzCenter = (p.z + gs + gw / 2) * MM;
            const bSet = getBackSettings(cab);
            const isVerticalPanel =
              p.partKey === 'gable_left' ||
              p.partKey === 'gable_right' ||
              p.partKey === 'desk_ped_divider';

            let gGeo: THREE.BoxGeometry | null = null;
            let gx = cx;
            let gy = cy;

            if (isVerticalPanel && d > (gs + gw + 4) * MM) {
              gGeo = new THREE.BoxGeometry(0.0018, Math.max(0.02, h - 0.002), gwM);
              if (p.partKey === 'gable_left') {
                gx = cx + w / 2 - 0.0004;
              } else if (p.partKey === 'gable_right') {
                gx = cx - w / 2 + 0.0004;
              } else {
                gx = cab.deskPedestalSide === 'left' ? cx - w / 2 + 0.0004 : cx + w / 2 - 0.0004;
              }
            } else if (!isVerticalPanel && d >= (gs + gw) * MM) {
              gGeo = new THREE.BoxGeometry(Math.max(0.02, w - 0.002), 0.0018, gwM);
              const isTopSide =
                p.partKey === 'carcass_top' ||
                p.partKey === 'top_cleat_back' ||
                p.partKey === 'sink_rail_back' ||
                p.partKey === 'corner_top_rail_back' ||
                p.partKey === 'grocery_top';
              gy = isTopSide ? cy - h / 2 + 0.0004 : cy + h / 2 - 0.0004;
            }

            if (gGeo && bSet.method === 'grooved') {
              const gMesh = new THREE.Mesh(gGeo, getGrooveChannelMaterial());
              gMesh.position.set(gx, gy, gzCenter);
              cabGroup.add(gMesh);
              explodablesRef.current.push({
                mesh: gMesh,
                basePos: gMesh.position.clone(),
                explodeDir: expDir,
              });
            }
          }
        }
      }

      // Adjustable Levelling Feet beneath plinth frame when enabled
      const cabPlinth = resolvePlinthSpec(cab);
      if (
        visibility.plinthBox &&
        cabPlinth.levellingFeet &&
        isCabinetFloorStandingForPlinth(cab) &&
        cab.elevation >= 0
      ) {
        const frontRails = panels.filter((pp) => pp.partKey.startsWith('plinth_front_rail'));
        const backRails = panels.filter((pp) => pp.partKey.startsWith('plinth_back_rail'));
        if (frontRails.length > 0 && backRails.length > 0) {
          const minFrontX = Math.min(...frontRails.map((fr) => fr.x));
          const maxFrontX = Math.max(...frontRails.map((fr) => fr.x + fr.w));
          const frontRail = frontRails[0];
          const backRail = backRails[0];
          const footH = Math.max(0.015, Math.min(0.04, (cabPlinth.levellingFootHeight ?? 25) * MM));
          const footMat = getHardwarePlasticMaterial('damper');
          const footY = cab.elevation * MM + footH / 2;
          const xCorners = [
            (minFrontX + 28) * MM,
            (maxFrontX - 28) * MM,
          ];
          const crossRails = panels.filter((pp) => pp.partKey.startsWith('plinth_cross_'));
          for (const cr of crossRails) {
            xCorners.push((cr.x + cr.w / 2) * MM);
          }
          const zRows = [
            (backRail.z + backRail.d / 2) * MM,
            (frontRail.z + frontRail.d / 2) * MM,
          ];
          for (const fx of xCorners) {
            for (const fz of zRows) {
              const foot = new THREE.Mesh(
                new THREE.CylinderGeometry(0.016, 0.02, footH, 12),
                footMat,
              );
              foot.position.set(fx, footY, fz);
              foot.castShadow = true;
              cabGroup.add(foot);
              explodablesRef.current.push({
                mesh: foot,
                basePos: foot.position.clone(),
                explodeDir: new THREE.Vector3(
                  (fx - cabCenterXM) * 0.22,
                  -0.78,
                  (fz - centerZMm * MM) * 0.25,
                ),
              });
            }
          }
        }
      }

      // Build authentic 3D drawer runner hardware (fixed outer track + moving rail + telescoping mid carrier)
      const runnerType = cab.runnerType ?? 'ball_bearing_full';
      const steelRunnerMat = getMetalMaterial('brushed_nickel');
      const epoxyRunnerMat = getHardwarePlasticMaterial('epoxy');
      const damperClipMat = getHardwarePlasticMaterial('damper');

      let extDrawerRank = 0;
      let intDrawerRank = 0;

      for (const [animKey, meta] of drawerMeta.entries()) {
        const rank = meta.isInternal ? intDrawerRank++ : extDrawerRank++;
        const drwCenterX = Number.isFinite(meta.minX) ? (meta.minX + meta.maxX) / 2 : cabCenterXM;
        const drwCenterY = Number.isFinite(meta.minY) ? (meta.minY + meta.maxY) / 2 : cabMidYM;
        const bayShiftX = (drwCenterX - cabCenterXM) * 0.45;
        const fanY = meta.isInternal
          ? (drwCenterY - intDrawerMidYM) * 0.45
          : (drwCenterY - extDrawerMidYM) * 0.48 - 0.04;
        const zOut = meta.isInternal ? 0.56 + rank * 0.14 : 0.72 + rank * 0.16;
        const dGrpExpDir = new THREE.Vector3(bayShiftX, fanY, zOut);

        explodablesRef.current.push({
          mesh: meta.dGrp,
          basePos: meta.dGrp.position.clone(),
          explodeDir: dGrpExpDir,
        });

        const openState = prevOpenMap.get(animKey) ?? (allOpenRef.current ? 1 : 0);
        const railLen = Math.max(0.18, meta.sideDepthM);
        const drawerTravelM =
          runnerType === 'ball_bearing_full'
            ? railLen * 0.98
            : runnerType === 'soft_close_undermount'
              ? railLen * 0.94
              : railLen * 0.74;

        let runnerMidCarrier: THREE.Group | undefined;
        const hasValidBounds =
          Number.isFinite(meta.minX) &&
          Number.isFinite(meta.maxX) &&
          Number.isFinite(meta.minY) &&
          Number.isFinite(meta.minZ);

        if (hasValidBounds) {
          const zMid = (meta.minZ + meta.maxZ) / 2;
          const leftRailX = meta.minX - 0.005;
          const rightRailX = meta.maxX + 0.005;

          if (runnerType === 'soft_close_undermount') {
            const underY = meta.minY - 0.004;
            for (const sx of [meta.minX + 0.012, meta.maxX - 0.012]) {
              const sideSign = sx < drwCenterX ? -1 : 1;
              const cabTrack = new THREE.Mesh(
                new THREE.BoxGeometry(0.01, 0.012, railLen),
                steelRunnerMat,
              );
              cabTrack.position.set(sx, underY, zMid);
              const lockClip = new THREE.Mesh(
                new THREE.BoxGeometry(0.016, 0.008, 0.022),
                damperClipMat,
              );
              lockClip.position.set(sx, underY - 0.002, meta.maxZ - 0.018);
              meta.motionGrp.add(lockClip);
              cabGroup.add(cabTrack);
              explodablesRef.current.push(
                {
                  mesh: cabTrack,
                  basePos: cabTrack.position.clone(),
                  explodeDir: new THREE.Vector3(bayShiftX + sideSign * 0.28, fanY - 0.04, zOut * 0.3),
                },
                {
                  mesh: lockClip,
                  basePos: lockClip.position.clone(),
                  explodeDir: new THREE.Vector3(0, -0.16, 0),
                },
              );
            }
            const midExplodeGrp = new THREE.Group();
            runnerMidCarrier = new THREE.Group();
            for (const sx of [meta.minX + 0.012, meta.maxX - 0.012]) {
              const midRail = new THREE.Mesh(
                new THREE.BoxGeometry(0.007, 0.008, railLen * 0.85),
                steelRunnerMat,
              );
              midRail.position.set(sx, underY + 0.003, zMid);
              runnerMidCarrier.add(midRail);
            }
            midExplodeGrp.add(runnerMidCarrier);
            cabGroup.add(midExplodeGrp);
            explodablesRef.current.push({
              mesh: midExplodeGrp,
              basePos: midExplodeGrp.position.clone(),
              explodeDir: new THREE.Vector3(bayShiftX, fanY - 0.06, zOut * 0.56),
            });
          } else if (runnerType === 'ball_bearing_full') {
            const midY = (meta.minY + meta.maxY) * 0.45;
            const midExplodeGrp = new THREE.Group();
            runnerMidCarrier = new THREE.Group();
            for (const sx of [leftRailX, rightRailX]) {
              const sideSign = sx < drwCenterX ? -1 : 1;
              const outerChannel = new THREE.Mesh(
                new THREE.BoxGeometry(0.006, 0.036, railLen),
                steelRunnerMat,
              );
              outerChannel.position.set(sx, midY, zMid);
              cabGroup.add(outerChannel);
              explodablesRef.current.push({
                mesh: outerChannel,
                basePos: outerChannel.position.clone(),
                explodeDir: new THREE.Vector3(bayShiftX + sideSign * 0.28, fanY, zOut * 0.3),
              });

              const midCage = new THREE.Mesh(
                new THREE.BoxGeometry(0.004, 0.026, railLen * 0.9),
                damperClipMat,
              );
              midCage.position.set(sx + (sx < (meta.minX + meta.maxX) / 2 ? 0.002 : -0.002), midY, zMid);
              runnerMidCarrier.add(midCage);

              const innerBar = new THREE.Mesh(
                new THREE.BoxGeometry(0.004, 0.02, railLen * 0.92),
                steelRunnerMat,
              );
              innerBar.position.set(sx + (sx < (meta.minX + meta.maxX) / 2 ? 0.004 : -0.004), midY, zMid);
              meta.motionGrp.add(innerBar);
              explodablesRef.current.push({
                mesh: innerBar,
                basePos: innerBar.position.clone(),
                explodeDir: new THREE.Vector3(sideSign * 0.2, 0, 0),
              });
            }
            midExplodeGrp.add(runnerMidCarrier);
            cabGroup.add(midExplodeGrp);
            explodablesRef.current.push({
              mesh: midExplodeGrp,
              basePos: midExplodeGrp.position.clone(),
              explodeDir: new THREE.Vector3(bayShiftX, fanY - 0.02, zOut * 0.56),
            });
          } else {
            // standard_roller: white powder-coated L-channel + rear/front nylon wheels
            const botY = meta.minY + 0.008;
            for (const sx of [leftRailX, rightRailX]) {
              const sideSign = sx < drwCenterX ? -1 : 1;
              const cabTrack = new THREE.Mesh(
                new THREE.BoxGeometry(0.006, 0.022, railLen),
                epoxyRunnerMat,
              );
              cabTrack.position.set(sx, botY, zMid);
              const frontWheel = new THREE.Mesh(
                new THREE.CylinderGeometry(0.009, 0.009, 0.005, 12),
                epoxyRunnerMat,
              );
              frontWheel.rotation.z = Math.PI / 2;
              frontWheel.position.set(sx, botY + 0.006, meta.maxZ - 0.015);
              cabGroup.add(cabTrack, frontWheel);
              const trackExp = new THREE.Vector3(bayShiftX + sideSign * 0.28, fanY, zOut * 0.3);
              explodablesRef.current.push(
                { mesh: cabTrack, basePos: cabTrack.position.clone(), explodeDir: trackExp },
                { mesh: frontWheel, basePos: frontWheel.position.clone(), explodeDir: trackExp },
              );

              const drwTrack = new THREE.Mesh(
                new THREE.BoxGeometry(0.005, 0.018, railLen * 0.95),
                epoxyRunnerMat,
              );
              drwTrack.position.set(
                sx + (sx < (meta.minX + meta.maxX) / 2 ? 0.003 : -0.003),
                botY + 0.005,
                zMid,
              );
              meta.motionGrp.add(drwTrack);
              explodablesRef.current.push({
                mesh: drwTrack,
                basePos: drwTrack.position.clone(),
                explodeDir: new THREE.Vector3(sideSign * 0.2, 0, 0),
              });
            }
          }
        }

        const initialTravel = 0; // Replay opening safely after rebuild.
        meta.motionGrp.position.set(0, 0, initialTravel);
        if (runnerMidCarrier) {
          runnerMidCarrier.position.z = initialTravel * 0.5;
        }

        // Specialty Pull-Out Inserts mounted on the sliding runner tray (Spice Caddy Wire Baskets & Twin Waste Bins)
        if (cab.type === 'spice_rack' && animKey.endsWith('__drawer_0')) {
          const tiers = Math.max(2, Math.min(6, cab.spiceTierCount ?? 4));
          const chromeMat = getMetalMaterial('chrome');
          const jarMat = new THREE.MeshStandardMaterial({
            color: 0xd97706,
            roughness: 0.35,
            metalness: 0.15,
            transparent: true,
            opacity: 0.85,
          });
          const lidMat = getHardwarePlasticMaterial('damper');
          const bx = Number.isFinite(meta.minX) ? (meta.minX + meta.maxX) / 2 : cabCenterXM;
          const bw = Number.isFinite(meta.minX) ? Math.max(0.06, meta.maxX - meta.minX - 0.014) : 0.1;
          const bz = Number.isFinite(meta.minZ) ? (meta.minZ + meta.maxZ) / 2 : (cab.depth * 0.5) * MM;
          const bd = Number.isFinite(meta.minZ) ? Math.max(0.18, meta.maxZ - meta.minZ - 0.024) : 0.38;
          const minY = cabBotYM + cab.materials.carcassThickness * MM + 0.05;
          const maxY = cabTopYM - cab.materials.carcassThickness * MM - 0.09;
          for (let t = 0; t < tiers; t++) {
            const ty = tiers === 1 ? minY : minY + ((maxY - minY) * t) / (tiers - 1);
            const tray = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.008, bd), chromeMat);
            tray.position.set(bx, ty, bz);
            const railL = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.005, bd), chromeMat);
            railL.position.set(bx - bw / 2 + 0.004, ty + 0.032, bz);
            const railR = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.005, bd), chromeMat);
            railR.position.set(bx + bw / 2 - 0.004, ty + 0.032, bz);
            meta.motionGrp.add(tray, railL, railR);
            for (let j = 0; j < 3; j++) {
              const jz = bz - bd * 0.32 + j * (bd * 0.32);
              const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.068, 12), jarMat);
              jar.position.set(bx, ty + 0.038, jz);
              const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.014, 12), lidMat);
              cap.position.set(bx, ty + 0.078, jz);
              meta.motionGrp.add(jar, cap);
            }
          }
        }

        if (cab.type === 'bin' && animKey.endsWith('__drawer_0')) {
          const bins = Math.max(1, Math.min(3, cab.binCount ?? 2));
          const binBodyMat = getHardwarePlasticMaterial('damper');
          const binRimMats = [
            new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45 }),
            new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.45 }),
            new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.45 }),
          ];
          const bx = Number.isFinite(meta.minX) ? (meta.minX + meta.maxX) / 2 : cabCenterXM;
          const bw = Number.isFinite(meta.minX) ? Math.max(0.14, meta.maxX - meta.minX - 0.028) : 0.28;
          const minZ = Number.isFinite(meta.minZ) ? meta.minZ + 0.02 : 0.08;
          const maxZ = Number.isFinite(meta.maxZ) ? meta.maxZ - 0.02 : 0.46;
          const binBaseY = cabBotYM + cab.materials.carcassThickness * MM + 0.034;
          const binH = Math.min(0.42, Math.max(0.22, (cab.height - 140) * MM));
          const slotD = (maxZ - minZ) / bins;
          for (let bIdx = 0; bIdx < bins; bIdx++) {
            const bz = minZ + (bIdx + 0.5) * slotD;
            const bRadius = Math.min(bw * 0.42, slotD * 0.42);
            const bucket = new THREE.Mesh(
              new THREE.CylinderGeometry(bRadius, bRadius * 0.84, binH, 16),
              binBodyMat,
            );
            bucket.position.set(bx, binBaseY + binH / 2, bz);
            const rim = new THREE.Mesh(
              new THREE.CylinderGeometry(bRadius + 0.008, bRadius + 0.006, 0.024, 16),
              binRimMats[bIdx % binRimMats.length],
            );
            rim.position.set(bx, binBaseY + binH + 0.01, bz);
            meta.motionGrp.add(bucket, rim);
          }
        }

        animatedPartsRef.current.push({
          key: animKey,
          role: 'drawer',
          cabinetId: cab.id,
          label: meta.label,
          hingeType: cab.hingeType ?? 'soft_close_110',
          runnerType,
          group: meta.dGrp,
          motionGroup: meta.motionGrp,
          targetOpen: openState,
          currentOpen: 0,
          pressPhase: 0,
          bouncePhase: 0,
          baseZ: 0,
          rotSign: 1,
          hingeSign: 1,
          outX: 0,
          outZ: 1,
          sideX: 1,
          sideZ: 0,
          maxAngleRad: 0,
          maxThrowZ: 0,
          maxClearX: 0,
          drawerTravelM,
          runnerMidCarrier,
          collisionProxies: meta.collisionProxies,
        });
      }

      // Steel Wine Rack Insert + Bottle Cradles (wine_steel)
      if (cab.type === 'wine_steel') {
        const chromeMat = getMetalMaterial('chrome');
        const bottleMat = new THREE.MeshStandardMaterial({
          color: 0x3b1824,
          roughness: 0.22,
          metalness: 0.12,
        });
        const foilMat = new THREE.MeshStandardMaterial({
          color: 0xc8a45c,
          roughness: 0.35,
          metalness: 0.65,
        });
        const tc = cab.materials.carcassThickness;
        const rows = Math.max(2, Math.min(6, cab.wineRackRows ?? 4));
        const cols = Math.max(2, Math.min(6, cab.wineRackCols ?? 3));
        const innerW_m = Math.max(0.14, (cab.width - 2 * tc) * MM);
        const startX_m = (fp.leftOffset + tc) * MM + 0.016;
        const endX_m = (fp.leftOffset + tc) * MM + innerW_m - 0.016;
        const rackD_m = Math.max(0.2, (cab.depth - 90) * MM);
        const rackZ_m = (cab.depth * 0.55) * MM;
        const wineExp = new THREE.Vector3(0, 0.05, 0.55);

        for (const px of [startX_m, endX_m]) {
          for (const pz of [rackZ_m - rackD_m * 0.36, rackZ_m + rackD_m * 0.36]) {
            const post = new THREE.Mesh(
              new THREE.CylinderGeometry(0.005, 0.005, (cab.height - 2 * tc) * MM, 10),
              chromeMat,
            );
            post.position.set(px, cabMidYM, pz);
            cabGroup.add(post);
            explodablesRef.current.push({
              mesh: post,
              basePos: post.position.clone(),
              explodeDir: wineExp,
            });
          }
        }
        const yBot = cabBotYM + tc * MM + 0.04;
        const yTop = cabTopYM - tc * MM - 0.06;
        for (let r = 0; r < rows; r++) {
          const ry = rows === 1 ? yBot : yBot + ((yTop - yBot) * r) / (rows - 1);
          for (const rz of [rackZ_m - rackD_m * 0.36, rackZ_m + rackD_m * 0.36]) {
            const bar = new THREE.Mesh(
              new THREE.CylinderGeometry(0.004, 0.004, Math.max(0.08, endX_m - startX_m), 10),
              chromeMat,
            );
            bar.rotation.z = Math.PI / 2;
            bar.position.set((startX_m + endX_m) / 2, ry, rz);
            cabGroup.add(bar);
            explodablesRef.current.push({
              mesh: bar,
              basePos: bar.position.clone(),
              explodeDir: wineExp,
            });
          }
          for (let c = 0; c < cols; c++) {
            const bx =
              cols === 1
                ? (startX_m + endX_m) / 2
                : startX_m + 0.04 + ((endX_m - startX_m - 0.08) * c) / (cols - 1);
            const bottle = new THREE.Mesh(
              new THREE.CylinderGeometry(0.032, 0.036, Math.min(0.26, rackD_m * 0.85), 14),
              bottleMat,
            );
            bottle.rotation.x = Math.PI / 2;
            bottle.position.set(bx, ry + 0.034, rackZ_m - 0.015);
            const neck = new THREE.Mesh(
              new THREE.CylinderGeometry(0.012, 0.018, 0.065, 10),
              foilMat,
            );
            neck.rotation.x = Math.PI / 2;
            neck.position.set(bx, ry + 0.034, rackZ_m + Math.min(0.14, rackD_m * 0.45));
            cabGroup.add(bottle, neck);
            explodablesRef.current.push(
              { mesh: bottle, basePos: bottle.position.clone(), explodeDir: wineExp },
              { mesh: neck, basePos: neck.position.clone(), explodeDir: wineExp },
            );
          }
        }
      }

      // 3D Appliances when enabled (Washing Machine, Fridge, Oven, Microwave, Extractor Canopy)
      const showAppliance = cab.appliance?.enabled !== false;
      if (showAppliance) {
        const tcM = cab.materials.carcassThickness * MM;
        const innerBayXM = (fp.leftOffset + cab.width / 2) * MM;
        const innerBayWM = Math.max(0.3, (cab.width - 2 * cab.materials.carcassThickness) * MM);
        const steelBodyMat = getMetalMaterial('silver');
        const chromeTrimMat = getMetalMaterial('chrome');
        const darkGlassMat = getGlassMaterial('tinted');
        const blackFasciaMat = new THREE.MeshStandardMaterial({
          color: 0x18181b,
          roughness: 0.25,
          metalness: 0.4,
        });
        const whiteAppMat = new THREE.MeshStandardMaterial({
          color: 0xf4f4f5,
          roughness: 0.3,
          metalness: 0.08,
        });

        if (cab.type === 'washing_machine') {
          const appW = Math.min(0.6, innerBayWM - 0.02);
          const appH = Math.min(0.84, cab.height * MM - tcM - 0.02);
          const appD = Math.min(0.56, cab.depth * MM - 0.02);
          const appGrp = new THREE.Group();
          appGrp.position.set(innerBayXM, cab.elevation * MM + appH / 2, (cab.depth * MM) - appD / 2 - 0.005);
          const body = new THREE.Mesh(new THREE.BoxGeometry(appW, appH, appD), whiteAppMat);
          body.castShadow = true;
          const drumRim = new THREE.Mesh(new THREE.TorusGeometry(appW * 0.27, 0.022, 12, 24), chromeTrimMat);
          drumRim.position.set(0, -0.03, appD / 2 + 0.006);
          const drumGlass = new THREE.Mesh(
            new THREE.CylinderGeometry(appW * 0.25, appW * 0.25, 0.018, 22),
            darkGlassMat,
          );
          drumGlass.rotation.x = Math.PI / 2;
          drumGlass.position.set(0, -0.03, appD / 2 + 0.004);
          const fascia = new THREE.Mesh(new THREE.BoxGeometry(appW - 0.01, 0.11, 0.014), blackFasciaMat);
          fascia.position.set(0, appH / 2 - 0.065, appD / 2 + 0.004);
          const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 16), chromeTrimMat);
          dial.rotation.x = Math.PI / 2;
          dial.position.set(0, appH / 2 - 0.065, appD / 2 + 0.012);
          appGrp.add(body, drumRim, drumGlass, fascia, dial);
          cabGroup.add(appGrp);
          explodablesRef.current.push({
            mesh: appGrp,
            basePos: appGrp.position.clone(),
            explodeDir: new THREE.Vector3(0, 0.04, 0.96),
          });
        }

        if (cab.type === 'fridge_opening') {
          const hasTopCup = cab.fridgeTopBox !== false && cab.height >= 2000;
          const alcoveHM = (hasTopCup ? Math.min(cab.height - 240, 1840) : cab.height) * MM;
          const appW = Math.max(0.5, innerBayWM - 0.03);
          const appH = Math.max(1.2, alcoveHM - 0.03);
          const appD = Math.max(0.48, cab.depth * MM - 0.04);
          const appGrp = new THREE.Group();
          appGrp.position.set(innerBayXM, cab.elevation * MM + appH / 2, cab.depth * MM - appD / 2 - 0.01);
          const body = new THREE.Mesh(new THREE.BoxGeometry(appW, appH, appD), steelBodyMat);
          body.castShadow = true;
          appGrp.add(body);

          if (cab.fridgeMode === 'double') {
            const topH = appH * 0.62;
            const botH = appH * 0.36;
            const topY = appH / 2 - topH / 2 - 0.006;
            const botY = -appH / 2 + botH / 2 + 0.006;
            for (const side of [-1, 1]) {
              const handleBar = new THREE.Mesh(
                new THREE.CylinderGeometry(0.008, 0.008, topH * 0.62, 10),
                chromeTrimMat,
              );
              handleBar.position.set(side * 0.04, topY, appD / 2 + 0.026);
              appGrp.add(handleBar);
            }
            const centerSeam = new THREE.Mesh(
              new THREE.BoxGeometry(0.005, appH - 0.01, 0.006),
              blackFasciaMat,
            );
            centerSeam.position.set(0, 0, appD / 2 + 0.002);
            const horizSeam = new THREE.Mesh(
              new THREE.BoxGeometry(appW - 0.01, 0.006, 0.006),
              blackFasciaMat,
            );
            horizSeam.position.set(0, -appH / 2 + botH + 0.01, appD / 2 + 0.002);
            const dispenser = new THREE.Mesh(
              new THREE.BoxGeometry(0.14, 0.24, 0.012),
              blackFasciaMat,
            );
            dispenser.position.set(-appW * 0.25, topY + 0.04, appD / 2 + 0.004);
            const botHandle = new THREE.Mesh(
              new THREE.CylinderGeometry(0.008, 0.008, appW * 0.7, 10),
              chromeTrimMat,
            );
            botHandle.rotation.z = Math.PI / 2;
            botHandle.position.set(0, botY + botH * 0.28, appD / 2 + 0.026);
            appGrp.add(centerSeam, horizSeam, dispenser, botHandle);
          } else {
            const topHandle = new THREE.Mesh(
              new THREE.CylinderGeometry(0.008, 0.008, appH * 0.42, 10),
              chromeTrimMat,
            );
            topHandle.position.set(appW * 0.36, appH * 0.18, appD / 2 + 0.024);
            const splitSeam = new THREE.Mesh(
              new THREE.BoxGeometry(appW - 0.01, 0.006, 0.006),
              blackFasciaMat,
            );
            splitSeam.position.set(0, -appH * 0.14, appD / 2 + 0.002);
            const lowHandle = new THREE.Mesh(
              new THREE.CylinderGeometry(0.008, 0.008, appH * 0.22, 10),
              chromeTrimMat,
            );
            lowHandle.position.set(appW * 0.36, -appH * 0.32, appD / 2 + 0.024);
            appGrp.add(topHandle, splitSeam, lowHandle);
          }
          cabGroup.add(appGrp);
          explodablesRef.current.push({
            mesh: appGrp,
            basePos: appGrp.position.clone(),
            explodeDir: new THREE.Vector3(0, 0.04, 0.96),
          });
        }

        if (cab.type === 'oven_hob') {
          const potTopM = (cab.elevation + fp.kickplateHeight + 160 + cab.materials.carcassThickness) * MM;
          const cavityH = Math.max(0.45, (cab.height - 160 - cab.materials.carcassThickness * 2) * MM - 0.01);
          const ovenW = Math.min(0.595, innerBayWM + 0.022);
          const ovenD = Math.min(0.55, cab.depth * MM - 0.02);
          const ovenGrp = new THREE.Group();
          ovenGrp.position.set(innerBayXM, potTopM + cavityH / 2, cab.depth * MM - ovenD / 2 + 0.008);
          const box = new THREE.Mesh(new THREE.BoxGeometry(ovenW, cavityH, ovenD), steelBodyMat);
          const glassDoor = new THREE.Mesh(
            new THREE.BoxGeometry(ovenW - 0.04, cavityH * 0.68, 0.016),
            blackFasciaMat,
          );
          glassDoor.position.set(0, -cavityH * 0.12, ovenD / 2 + 0.006);
          const windowPane = new THREE.Mesh(
            new THREE.BoxGeometry(ovenW - 0.11, cavityH * 0.42, 0.008),
            darkGlassMat,
          );
          windowPane.position.set(0, -cavityH * 0.13, ovenD / 2 + 0.014);
          const ovenBar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.007, 0.007, ovenW * 0.78, 12),
            chromeTrimMat,
          );
          ovenBar.rotation.z = Math.PI / 2;
          ovenBar.position.set(0, cavityH * 0.18, ovenD / 2 + 0.032);
          const ctrlStrip = new THREE.Mesh(
            new THREE.BoxGeometry(ovenW - 0.02, 0.085, 0.014),
            blackFasciaMat,
          );
          ctrlStrip.position.set(0, cavityH / 2 - 0.055, ovenD / 2 + 0.005);
          for (const kx of [-ovenW * 0.28, 0, ovenW * 0.28]) {
            const knob = new THREE.Mesh(
              new THREE.CylinderGeometry(0.016, 0.016, 0.018, 12),
              chromeTrimMat,
            );
            knob.rotation.x = Math.PI / 2;
            knob.position.set(kx, cavityH / 2 - 0.055, ovenD / 2 + 0.016);
            ovenGrp.add(knob);
          }
          ovenGrp.add(box, glassDoor, windowPane, ovenBar, ctrlStrip);
          cabGroup.add(ovenGrp);
          explodablesRef.current.push({
            mesh: ovenGrp,
            basePos: ovenGrp.position.clone(),
            explodeDir: new THREE.Vector3(0, 0.06, 0.92),
          });
        }

        if (cab.type === 'microwave') {
          const recessH = Math.min(cab.height - 200, cab.microwaveRecessHeight ?? 380) * MM;
          const mwW = Math.min(0.54, innerBayWM - 0.03);
          const mwH = Math.min(0.32, recessH - 0.03);
          const mwD = Math.min(0.34, cab.depth * MM - 0.03);
          const mwGrp = new THREE.Group();
          mwGrp.position.set(
            innerBayXM,
            cabBotYM + tcM + mwH / 2 + 0.004,
            cab.depth * MM - mwD / 2 - 0.006,
          );
          const body = new THREE.Mesh(new THREE.BoxGeometry(mwW, mwH, mwD), steelBodyMat);
          const win = new THREE.Mesh(
            new THREE.BoxGeometry(mwW * 0.65, mwH * 0.78, 0.012),
            blackFasciaMat,
          );
          win.position.set(-mwW * 0.12, 0, mwD / 2 + 0.005);
          const pad = new THREE.Mesh(
            new THREE.BoxGeometry(mwW * 0.2, mwH * 0.78, 0.01),
            darkGlassMat,
          );
          pad.position.set(mwW * 0.34, 0, mwD / 2 + 0.005);
          mwGrp.add(body, win, pad);
          cabGroup.add(mwGrp);
          explodablesRef.current.push({
            mesh: mwGrp,
            basePos: mwGrp.position.clone(),
            explodeDir: new THREE.Vector3(0, -0.05, 0.88),
          });
        }

        if (cab.type === 'extractor_top') {
          const hoodW = Math.max(0.4, innerBayWM - 0.01);
          const hoodD = Math.max(0.2, (cab.depth - 140) * MM);
          const hoodGrp = new THREE.Group();
          hoodGrp.position.set(innerBayXM, cabBotYM + 0.02, (cab.depth * 0.5) * MM);
          const tray = new THREE.Mesh(new THREE.BoxGeometry(hoodW, 0.032, hoodD), steelBodyMat);
          const baffle = new THREE.Mesh(
            new THREE.BoxGeometry(hoodW * 0.82, 0.01, hoodD * 0.72),
            chromeTrimMat,
          );
          baffle.position.y = -0.016;
          hoodGrp.add(tray, baffle);
          cabGroup.add(hoodGrp);
          explodablesRef.current.push({
            mesh: hoodGrp,
            basePos: hoodGrp.position.clone(),
            explodeDir: new THREE.Vector3(0, -0.36, 0.25),
          });
        }
      }

      // Hanging rail 3D chrome rod + end sockets
      if (
        cab.hangingRail &&
        cab.type !== 'desk' &&
        cab.type !== 'corner' &&
        cab.type !== 'corner_wall' &&
        cab.type !== 'grocery_corner'
      ) {
        const tc = cab.materials.carcassThickness;
        const bayInfo = computeCabinetBayLayout(cab);
        const bayW = bayInfo.bayWidths[0] ?? (cab.width - 2 * tc);
        const railLen = (bayW - 12) * MM;
        const railX = (fp.leftOffset + tc + bayW / 2) * MM;
        const railY = getEffectiveHangingRailWorldY(cab) * MM;
        const railZ = (cab.depth * 0.52) * MM;

        const rod = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.012, railLen, 16),
          getMetalMaterial('chrome'),
        );
        rod.rotation.z = Math.PI / 2;
        rod.position.set(railX, railY, railZ);
        rod.castShadow = true;
        cabGroup.add(rod);
        explodablesRef.current.push({
          mesh: rod,
          basePos: rod.position.clone(),
          explodeDir: new THREE.Vector3((railX - cabCenterXM) * 0.55, 0.08, 0.54),
        });
      }

      // Selection wireframe highlight box
      if (isSelected) {
        const effD =
          cab.type === 'corner' || cab.type === 'grocery_corner' || cab.type === 'corner_wall'
            ? (cab.cornerReturnLength ?? 900)
            : cab.depth;
        const boxW = fp.totalWidth * MM + 0.016;
        const boxH = (fp.kickplateHeight + cab.height) * MM + 0.016;
        const boxD = effD * MM + 0.03;
        const edgesGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(boxW, boxH, boxD));
        const line = new THREE.LineSegments(
          edgesGeo,
          new THREE.LineBasicMaterial({ color: 0xf59e0b }),
        );
        line.position.set(
          (fp.totalWidth / 2) * MM,
          (cab.elevation + (fp.kickplateHeight + cab.height) / 2) * MM,
          (effD / 2) * MM,
        );
        cabGroup.add(line);
      }
    }

    if (explodedCurrentRef.current > 0.001) {
      for (const entry of explodablesRef.current) {
        entry.mesh.position
          .copy(entry.basePos)
          .addScaledVector(entry.explodeDir, explodedCurrentRef.current);
      }
    }

    requestRenderRef.current();
    return () => {
      seamLineMat.dispose();
      seamLineXrayMat.dispose();
    };
  }, [colors, grainScale, presentationMode, run, selectedCabinetId, sheetSettings, showRoomWalls, theme, visibility, xray]);

  const toggleInspectInside = () => {
    const next = !inspectInsideRef.current;
    inspectInsideRef.current = next;
    setInspectInside(next);
    for (const anim of animatedPartsRef.current) {
      if (anim.role !== 'drawer') anim.group.visible = !next;
    }
    requestRenderRef.current();
    showToastHint(next
      ? 'Inspect Inside: movable doors hidden for viewing only'
      : 'Doors visible — collision-safe movement restored');
  };

  // Trigger Open All / Close All
  const toggleAllOpen = () => {
    const next = !allOpenRef.current;
    allOpenRef.current = next;
    setAllOpen(next);
    for (const anim of animatedPartsRef.current) {
      anim.collisionBlocked = false;
      anim.targetOpen = next ? 1 : 0;
      if (next && anim.hingeType === 'push_tip_on' && anim.currentOpen < 0.04) {
        anim.pressPhase = 0.001;
      }
    }
    requestRenderRef.current();
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div
      ref={stageOuterRef}
      className={`relative w-full h-full overflow-hidden select-none flex items-center justify-center ${
        presentationMode ? 'bg-zinc-950' : ''
      }`}
    >
      {/* Isolated WebGL canvas mount — aspect-locked to 16:9 or 9:16 in Presentation Mode */}
      <div
        ref={mountRef}
        style={
          presentationMode && stageBounds
            ? { width: `${stageBounds.w}px`, height: `${stageBounds.h}px` }
            : undefined
        }
        className={
          presentationMode
            ? `relative overflow-hidden shadow-2xl ${
                isRecording
                  ? 'ring-2 ring-red-500/80'
                  : 'ring-1 ring-white/15'
              }`
            : 'w-full h-full'
        }
      />

      {/* Top Minimal Mode Bar */}
      <div className="absolute top-3 inset-x-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePresentation}
            className={`pointer-events-auto inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium border shadow-sm whitespace-nowrap transition-colors cursor-pointer ${
              presentationMode
                ? 'bg-[#F36C0B] text-white border-[#F36C0B]'
                : 'bg-white dark:bg-[#111C2E] text-[#172B45] dark:text-slate-100 border-[#E2E8F0] dark:border-[#1E2E47] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
            }`}
          >
            {presentationMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{presentationMode ? 'Exit Presentation' : 'Presentation Mode'}</span>
          </button>

          {presentationMode && (
            <div
              className={`pointer-events-auto px-3 py-2 rounded-xl bg-zinc-900 text-zinc-100 text-xs border border-zinc-700 truncate ${
                presentationHint ? 'block max-w-[240px] sm:max-w-md' : 'hidden sm:block max-w-md'
              }`}
            >
              {presentationHint ?? 'Tap any door or drawer to open / close'}
            </div>
          )}
          {!presentationMode && presentationHint && (
            <div role="status" title={presentationHint}
              className="pointer-events-auto max-w-[220px] sm:max-w-md px-3 py-2 rounded-xl bg-zinc-900 text-white text-[11px] border border-zinc-700 shadow-sm">
              {presentationHint}
            </div>
          )}
        </div>

        {presentationMode && (
          <div className="pointer-events-auto flex items-center gap-2">
            {isRecording && (
              <div className="inline-flex items-center gap-2 min-h-[36px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold border border-red-500 shadow-sm tabular-nums whitespace-nowrap">
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <span>REC 4K {captureAspect}</span>
                <span>{formatDuration(recordingSeconds)}</span>
              </div>
            )}
            <div className="hidden md:inline-flex items-center min-h-[36px] px-2.5 py-1 rounded-xl bg-zinc-900 text-zinc-300 text-[11px] font-medium border border-zinc-800 tabular-nums whitespace-nowrap">
              {captureAspect === '16:9' ? '4K Web/PC · 3840×2160' : '4K Mobile · 2160×3840'}
            </div>
          </div>
        )}
      </div>

      {/* Bottom-Centered 3D Control Dock (Zero backdrop-filter over WebGL!) */}
      <div
        className={`absolute left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 p-1.5 rounded-2xl border shadow-lg max-w-[calc(100%-16px)] overflow-x-auto ${
          theme === 'dark'
            ? 'bg-[#111C2E] border-[#1E2E47] text-slate-100'
            : 'bg-white border-[#E2E8F0] text-[#172B45]'
        } ${presentationMode ? 'bottom-4' : 'bottom-3'}`}
      >
        {presentationMode ? (
          <>
            <button
              type="button"
              onClick={toggleAllOpen}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#F36C0B] hover:bg-[#D95D04] text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <DoorOpen className="w-3.5 h-3.5" />
              <span>{allOpen ? 'Close All' : 'Open All'}</span>
            </button>

            <button
              type="button"
              onClick={toggleInspectInside}
              aria-pressed={inspectInside}
              title="Temporarily hide moving door leaves to see shelves, rails and internal drawers. Does not alter the design."
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                inspectInside
                  ? 'bg-teal-700 text-white'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{inspectInside ? 'Show Doors' : 'Inspect Inside'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowRoomWalls((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                showRoomWalls
                  ? 'bg-[#082D5B] text-white'
                  : 'hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Room</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setLightingPreset((p) =>
                  p === 'studio' ? 'warm' : p === 'warm' ? 'showroom' : 'studio',
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sun className="w-3.5 h-3.5 text-[#F36C0B]" />
              <span className="capitalize">{lightingPreset} Light</span>
            </button>

            <button
              type="button"
              onClick={() => setPresentationFloor((p) => p === 'tiles' ? 'plain' : p === 'plain' ? 'timber' : 'tiles')}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
              title="Change presentation floor"
            >
              <Square className="w-3.5 h-3.5" />
              <span className="capitalize">{presentationFloor} Floor</span>
            </button>

            <button
              type="button"
              onClick={cycleGrainScale}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
              title="Change visual grain scale without changing cutting dimensions"
            >
              <span className="capitalize">Grain: {grainScale}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !underneathView;
                setUnderneathView(next);
                toggleUnderneathCameraRef.current(next);
              }}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                underneathView
                  ? 'bg-[#082D5B] text-white'
                  : 'hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
              }`}
              title="Orbit or jump straight underneath to inspect plinth box, feet & underside"
            >
              <ArrowDownUp className="w-3.5 h-3.5 text-[#F36C0B]" />
              <span>{underneathView ? 'Top View' : 'Underneath'}</span>
            </button>

            <button
              type="button"
              onClick={() => recenterCameraRef.current()}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
              title="Fit design inside current 16:9 or 9:16 frame"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fit</span>
            </button>

            <div className="h-6 w-px bg-[#E2E8F0] dark:bg-[#1E2E47] mx-0.5 shrink-0" />

            {/* 16:9 (PC / Web) vs 9:16 (Mobile) 4K Format Switcher */}
            <div
              className="inline-flex items-center p-0.5 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1320] border border-[#E2E8F0] dark:border-[#1E2E47] shrink-0"
              role="group"
              aria-label="4K aspect ratio"
            >
              <button
                type="button"
                disabled={isRecording}
                onClick={() => setCaptureAspect('16:9')}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  captureAspect === '16:9'
                    ? 'bg-[#082D5B] text-white shadow-sm'
                    : 'text-[#64748B] dark:text-slate-300 hover:text-[#172B45] dark:hover:text-white'
                } ${isRecording ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                title="16:9 Widescreen 4K (3840×2160) for Web & Computer"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>16:9</span>
              </button>
              <button
                type="button"
                disabled={isRecording}
                onClick={() => setCaptureAspect('9:16')}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  captureAspect === '9:16'
                    ? 'bg-[#082D5B] text-white shadow-sm'
                    : 'text-[#64748B] dark:text-slate-300 hover:text-[#172B45] dark:hover:text-white'
                } ${isRecording ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                title="9:16 Vertical 4K (2160×3840) for Mobile"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>9:16</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => takeScreenshotRef.current(captureAspect)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
              title={`Save 4K PNG screenshot (${captureAspect === '16:9' ? '3840×2160' : '2160×3840'})`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>4K Photo</span>
            </button>

            <button
              type="button"
              onClick={() =>
                isRecording
                  ? stopRecordingRef.current()
                  : startRecordingRef.current(captureAspect)
              }
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                isRecording
                  ? 'bg-red-600 hover:bg-red-700 text-white tabular-nums'
                  : 'bg-[#082D5B] hover:bg-[#0756A5] text-white'
              }`}
              title={
                isRecording
                  ? 'Stop and save 4K video'
                  : `Record 4K ${captureAspect} video (${captureAspect === '16:9' ? '3840×2160' : '2160×3840'})`
              }
            >
              {isRecording ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop {formatDuration(recordingSeconds)}</span>
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5 text-red-400" />
                  <span>Record 4K</span>
                </>
              )}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setExploded((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                exploded
                  ? 'bg-[#F36C0B] text-white'
                  : 'hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Explode</span>
            </button>

            <button
              type="button"
              onClick={() => setXray((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                xray
                  ? 'bg-teal-700 text-white'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>X-Ray</span>
            </button>

            <button
              type="button"
              onClick={toggleAllOpen}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                allOpen
                  ? 'bg-zinc-900 text-white dark:bg-zinc-700'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <DoorOpen className="w-3.5 h-3.5" />
              <span>{allOpen ? 'Close' : 'Open'}</span>
            </button>

            <button
              type="button"
              onClick={toggleInspectInside}
              aria-pressed={inspectInside}
              title="Temporarily hide moving door leaves to see shelves, rails and internal drawers. Does not alter the design."
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                inspectInside
                  ? 'bg-teal-700 text-white'
                  : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{inspectInside ? 'Show Doors' : 'Inspect Inside'}</span>
            </button>

            <button
              type="button"
              onClick={() => recenterCameraRef.current()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
              title="Reset camera framing"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fit</span>
            </button>

            <button
              type="button"
              onClick={cycleGrainScale}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] whitespace-nowrap shrink-0 cursor-pointer"
              title="Change visual grain scale without changing cutting dimensions"
            >
              <span className="capitalize">Grain: {grainScale}</span>
            </button>

            <div className="h-5 w-px bg-zinc-200 dark:bg-zinc-700 mx-0.5 shrink-0" />

            {(
              [
                ['plinthBox', 'Plinth'],
                ['kickplate', 'Kick'],
                ['cleats', 'Cleats'],
                ['handles', 'Handles'],
                ['hinges', 'Hinges'],
                ['drawersRunners', 'Drawers'],
              ] as [keyof ViewportVisibility, string][]
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  setVisibility((prev) => ({
                    ...prev,
                    [k]: !prev[k],
                  }))
                }
                className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  visibility[k]
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border border-zinc-300 dark:border-zinc-600'
                    : 'text-zinc-400 dark:text-zinc-500 line-through hover:bg-zinc-100/60 dark:hover:bg-zinc-800/60'
                }`}
                title={`Toggle ${lbl} visibility`}
              >
                {lbl}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
