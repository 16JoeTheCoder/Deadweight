import {
  Color3, MeshBuilder, PhysicsAggregate, PhysicsShapeType, StandardMaterial, Vector3,
} from '@babylonjs/core';
import { flatMaterial } from './Arena';
import { Layer } from './magneticTarget';
import type { World } from './World';

export const COURSE_START = new Vector3(-17.5, 0, -23.5);
export const COURSE_FINISH = new Vector3(-24.5, 0, -22.5);

const LANE_EAST_X = -17.5;
const LANE_WEST_X = -24.5;

const RAMP_ANGLE_DEG = 20;
const RAMP_ANGLE_RAD = (RAMP_ANGLE_DEG * Math.PI) / 180;
const RAMP_THICKNESS = 0.4;
const RAMP_HIGH_Z = 18.8;
const RAMP_HIGH_Y = 2.8;
const RAMP_LOW_Y = 0.8;

function staticBox(
  world: World,
  name: string,
  size: Vector3,
  pos: Vector3,
  mat: StandardMaterial,
  rotX = 0,
): void {
  const box = MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, world.scene);
  box.position.copyFrom(pos);
  if (rotX !== 0) box.rotation.x = rotX;
  box.material = mat;
  const agg = new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0 }, world.scene);
  agg.shape.filterMembershipMask = Layer.WORLD;
}

function flatPad(
  world: World,
  name: string,
  size: Vector3,
  pos: Vector3,
  mat: StandardMaterial,
): void {
  const box = MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, world.scene);
  box.position.copyFrom(pos);
  box.material = mat;
}

/** Greybox movement test course contained strictly in x in [-28, -14], z in [-26, 26]. */
export function buildCourse(world: World): void {
  const startMat = flatMaterial(world, 'course-start', new Color3(0.15, 0.78, 0.85), 0.2);
  const sprintMat = flatMaterial(world, 'course-sprint', new Color3(0.26, 0.48, 0.72));
  const barMat = flatMaterial(world, 'course-bar', new Color3(0.92, 0.48, 0.14));
  const postMat = flatMaterial(world, 'course-post', new Color3(0.55, 0.30, 0.12));
  const gapDeckMat = flatMaterial(world, 'course-gap-deck', new Color3(0.32, 0.68, 0.36));
  const stepBMat = flatMaterial(world, 'course-step-b', new Color3(0.56, 0.72, 0.25));
  const stepCMat = flatMaterial(world, 'course-step-c', new Color3(0.82, 0.72, 0.22));
  const highDeckMat = flatMaterial(world, 'course-high-deck', new Color3(0.82, 0.62, 0.22));
  const rampMat = flatMaterial(world, 'course-ramp', new Color3(0.88, 0.34, 0.28));
  const wallMat = flatMaterial(world, 'course-wall', new Color3(0.44, 0.34, 0.78));
  const landMat = flatMaterial(world, 'course-landing', new Color3(0.76, 0.30, 0.62));
  const runoutMat = flatMaterial(world, 'course-runout', new Color3(0.32, 0.36, 0.44));
  const finishMat = flatMaterial(world, 'course-finish', new Color3(0.18, 0.85, 0.42), 0.25);

  // --- East lane (northbound +Z): start -> sprint -> slide under bar -> gaps & step-ups ---
  flatPad(world, 'course-start-pad', new Vector3(4.6, 0.04, 2.2), new Vector3(LANE_EAST_X, 0.02, -23.5), startMat);
  flatPad(world, 'course-sprint-strip', new Vector3(4.2, 0.03, 9.4), new Vector3(LANE_EAST_X, 0.015, -17.7), sprintMat);

  // Low bar / slide ceiling: bottom at y=1.45 (blocks standing 2.0m, clears sliding 1.1m).
  staticBox(world, 'course-lowbar-beam', new Vector3(4.5, 0.65, 3.2), new Vector3(LANE_EAST_X, 1.775, -11.4), barMat);
  staticBox(world, 'course-lowbar-post-l', new Vector3(0.45, 2.4, 3.2), new Vector3(-19.975, 1.2, -11.4), postMat);
  staticBox(world, 'course-lowbar-post-r', new Vector3(0.45, 2.4, 3.2), new Vector3(-15.025, 1.2, -11.4), postMat);

  // Launch platform -> 3.8m gap (coyote + jump buffer) -> Deck A -> ascending gaps to North High Deck.
  staticBox(world, 'course-launch', new Vector3(4.4, 1.0, 3.6), new Vector3(LANE_EAST_X, 0.5, -5.2), gapDeckMat);
  staticBox(world, 'course-deck-a', new Vector3(4.4, 1.0, 3.8), new Vector3(LANE_EAST_X, 0.5, 2.3), gapDeckMat);
  staticBox(world, 'course-deck-b', new Vector3(4.4, 1.9, 4.0), new Vector3(LANE_EAST_X, 0.95, 8.4), stepBMat);
  staticBox(world, 'course-deck-c', new Vector3(4.4, 2.8, 4.0), new Vector3(LANE_EAST_X, 1.4, 14.6), stepCMat);

  // --- North turnaround deck (connects East lane to downhill ramp on West lane) ---
  staticBox(world, 'course-high-deck', new Vector3(12.2, 2.8, 5.2), new Vector3(-20.9, 1.4, 21.4), highDeckMat);

  // --- West lane (southbound -Z): 20 deg ramp -> parallel wall-run walls -> elevated landing -> finish ---
  const sinA = Math.sin(RAMP_ANGLE_RAD);
  const cosA = Math.cos(RAMP_ANGLE_RAD);
  const rampLen = (RAMP_HIGH_Y - RAMP_LOW_Y) / sinA;
  const halfT = RAMP_THICKNESS / 2;
  const halfL = rampLen / 2;
  // In Babylon LH coords, rotation.x = -angle lifts local +Z and lowers local -Z.
  const rampCenterY = RAMP_HIGH_Y - halfT * cosA - halfL * sinA;
  const rampCenterZ = RAMP_HIGH_Z + halfT * sinA - halfL * cosA;
  staticBox(
    world,
    'course-ramp',
    new Vector3(4.4, RAMP_THICKNESS, rampLen),
    new Vector3(LANE_WEST_X, rampCenterY, rampCenterZ),
    rampMat,
    -RAMP_ANGLE_RAD,
  );

  // Two parallel vertical walls: inner faces at x=-26.5 and x=-22.5 (4.0m apart), 16m long, 6m tall.
  staticBox(world, 'course-wall-w', new Vector3(0.6, 6.0, 16.0), new Vector3(-26.8, 3.0, 2.5), wallMat);
  staticBox(world, 'course-wall-e', new Vector3(0.6, 6.0, 16.0), new Vector3(-22.2, 3.0, 2.5), wallMat);

  // Elevated landing platform (y=2.0m drop to floor gives crisp landing dip feedback).
  staticBox(world, 'course-landing', new Vector3(4.4, 2.0, 5.0), new Vector3(LANE_WEST_X, 1.0, -11.0), landMat);
  flatPad(world, 'course-runout-strip', new Vector3(3.6, 0.03, 7.7), new Vector3(LANE_WEST_X, 0.015, -17.35), runoutMat);

  // Non-colliding finish pad.
  flatPad(world, 'course-finish-pad', new Vector3(4.6, 0.04, 2.6), new Vector3(LANE_WEST_X, 0.02, -22.5), finishMat);
}
