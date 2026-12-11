import {
  Color3, DirectionalLight, HemisphericLight, MeshBuilder, PhysicsAggregate, PhysicsShapeType, StandardMaterial, Vector3,
} from '@babylonjs/core';
import { Layer, looseCollideMask, type IMagneticTarget } from './magneticTarget';
import type { World } from './World';

// Greybox layout data.
const ARENA_SIZE = 60;
const COVER: [x: number, z: number, w: number, h: number, d: number][] = [
  [-6, 6, 3, 1.2, 1], [6, 8, 1, 2.4, 4], [0, 16, 5, 1, 1], [-11, -2, 1.5, 3, 1.5], [10, -6, 4, 1.4, 1.2],
];
const PROPS: [x: number, z: number, size: number, mass: number][] = [
  [-3, 3, 0.4, 5], [-2, 4, 0.5, 8], [3, 3, 0.6, 15], [4, 5, 0.8, 30], [-5, 1, 1.0, 60], [2, -3, 0.4, 5],
  [-2, -4, 0.6, 15],
];
export const DUMMY_SPAWNS = [new Vector3(-4, 0, 11), new Vector3(0, 0, 9), new Vector3(4, 0, 12)];
export const PLAYER_SPAWN = new Vector3(0, 0, -2);
export const RIFLE_SPAWNS = [new Vector3(5, 0.5, 0), new Vector3(-7, 0.5, 4)];

export function flatMaterial(world: World, name: string, color: Color3, emissive = 0): StandardMaterial {
  const existing = world.scene.getMaterialByName(name);
  if (existing) return existing as StandardMaterial;
  const m = new StandardMaterial(name, world.scene);
  m.diffuseColor = color;
  m.specularColor = new Color3(0.08, 0.08, 0.08);
  m.emissiveColor = color.scale(emissive);
  return m;
}

function staticBox(world: World, name: string, size: Vector3, pos: Vector3, mat: StandardMaterial): void {
  const box = MeshBuilder.CreateBox(name, { width: size.x, height: size.y, depth: size.z }, world.scene);
  box.position.copyFrom(pos);
  box.material = mat;
  const agg = new PhysicsAggregate(box, PhysicsShapeType.BOX, { mass: 0 }, world.scene);
  agg.shape.filterMembershipMask = Layer.WORLD;
}

export function buildArena(world: World): void {
  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), world.scene);
  hemi.intensity = 0.7;
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.3), world.scene);
  sun.intensity = 0.7;

  const floor = flatMaterial(world, 'floor', new Color3(0.3, 0.32, 0.35));
  const cover = flatMaterial(world, 'cover', new Color3(0.45, 0.47, 0.5));
  staticBox(world, 'ground', new Vector3(ARENA_SIZE, 1, ARENA_SIZE), new Vector3(0, -0.5, 0), floor);
  const half = ARENA_SIZE / 2;
  const walls = [[0, half, ARENA_SIZE, 1], [0, -half, ARENA_SIZE, 1], [half, 0, 1, ARENA_SIZE], [-half, 0, 1, ARENA_SIZE]];
  for (const [x, z, w, d] of walls) staticBox(world, 'wall', new Vector3(w, 4, d), new Vector3(x, 2, z), cover);
  COVER.forEach(([x, z, w, h, d], i) => staticBox(world, `cover${i}`, new Vector3(w, h, d), new Vector3(x, h / 2, z), cover));
}

let propSerial = 0;

export function spawnProp(world: World, position: Vector3, size: number, mass: number): IMagneticTarget {
  if (world.props.length >= world.config.limits.maxProps) removeProp(world, world.props[0]);
  const id = `prop-${++propSerial}`;
  const mesh = MeshBuilder.CreateBox(id, { size }, world.scene);
  mesh.position.copyFrom(position);
  mesh.material = flatMaterial(world, 'prop', new Color3(0.75, 0.5, 0.2));
  const agg = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, { mass, friction: 0.8, restitution: 0.1 }, world.scene);
  agg.shape.filterMembershipMask = Layer.PROP;
  agg.shape.filterCollideMask = looseCollideMask(Layer.PROP);
  const prop: IMagneticTarget = {
    id, type: 'PROP', mass, radius: size * 0.7, mesh, ownerId: null, held: false,
    get body() {
      return mesh.isDisposed() ? null : agg.body;
    },
  };
  mesh.metadata = { target: prop };
  world.props.push(prop);
  world.targets.add(prop);
  return prop;
}

function removeProp(world: World, prop: IMagneticTarget): void {
  world.targets.delete(prop);
  world.props.splice(world.props.indexOf(prop), 1);
  const body = prop.body;
  body?.shape?.dispose();
  body?.dispose();
  prop.mesh.dispose();
}

export function resetProps(world: World): void {
  while (world.props.length) removeProp(world, world.props[0]);
  PROPS.forEach(([x, z, size, mass]) => spawnProp(world, new Vector3(x, size / 2 + 0.01, z), size, mass));
}
