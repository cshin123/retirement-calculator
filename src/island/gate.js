import * as T from '../../vendor/three-0.160.0/three.module.min.js';
import { mix, seeded, smooth } from './math.js';

const OPENING = 9; // half the width of the way through
const TOWER_X = 13.5;

/**
 * The giant sea gate at the start of the way in. It stands at sea level, facing +z.
 *
 * @param {(color: string, size: number, x: number, y: number, z: number) => T.Sprite} glow
 */
export function createGate(glow) {
  const group = new T.Group();
  const paint = (color, extra) => new T.MeshLambertMaterial({ color, flatShading: true, ...extra });
  const stone = paint('#a99ba6');
  const darkStone = paint('#6f6a80');
  const wood = paint('#7a4a30');
  const gold = paint('#ffc566', { emissive: '#ffa93d', emissiveIntensity: 0.3 });
  const add = (geometry, material, x, y, z, parent = group) => {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const box = (w, h, d) => new T.BoxGeometry(w, h, d);

  // Two towers, joined by an arch over the doors.
  for (const side of [-1, 1]) {
    const x = side * TOWER_X;
    add(new T.CylinderGeometry(4.6, 6.2, 34, 9), stone, x, 14, 0);
    add(new T.CylinderGeometry(5.6, 5.2, 2.4, 9), darkStone, x, 31.5, 0);
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2;
      const merlon = add(box(2, 2.6, 1.3), stone, 0, 33.6, 0);
      merlon.position.x = x + Math.sin(angle) * 4.7;
      merlon.position.z = Math.cos(angle) * 4.7;
      merlon.rotation.y = angle;
    }
    add(new T.CylinderGeometry(5.3, 5.3, 1, 9), gold, x, 21.5, 0);
    add(new T.CylinderGeometry(0.8, 0.6, 2, 6), gold, side * 9.9, 13, 5.4);
  }
  const arch = new T.Shape();
  arch.moveTo(-OPENING - 1, 14);
  arch.lineTo(-OPENING - 1, 30);
  arch.lineTo(0, 35);
  arch.lineTo(OPENING + 1, 30);
  arch.lineTo(OPENING + 1, 14);
  arch.lineTo(OPENING, 14);
  arch.absarc(0, 14, OPENING, 0, Math.PI, false);
  const archGeometry = new T.ExtrudeGeometry(arch, { depth: 6, bevelEnabled: false });
  add(archGeometry, stone, 0, 0, -3);
  add(new T.TorusGeometry(OPENING + 0.4, 0.5, 6, 28, Math.PI), gold, 0, 14, 3.1);
  // The sun over the arch.
  add(new T.CylinderGeometry(1.9, 1.9, 0.8, 20).rotateX(Math.PI / 2), gold, 0, 28.2, 3.2);
  for (let i = 0; i < 12; i++) {
    const ray = add(box(0.4, 1.4, 0.5), gold, 0, 0, 3.2);
    const angle = (i / 12) * Math.PI * 2;
    ray.position.set(Math.sin(angle) * 3, 28.2 + Math.cos(angle) * 3, 3.2);
    ray.rotation.z = -angle;
  }

  // Doors with rounded tops, hinged at the towers.
  const doors = [-1, 1].map((side) => {
    const hinge = new T.Group();
    hinge.position.set(side * OPENING, 0, 0.4);
    const leaf = new T.Shape();
    leaf.moveTo(0, -3);
    leaf.lineTo(0, 14);
    leaf.absarc(OPENING, 14, OPENING, Math.PI, Math.PI / 2, true);
    leaf.lineTo(OPENING, -3);
    const geometry = new T.ExtrudeGeometry(leaf, { depth: 0.9, bevelEnabled: false });
    if (side > 0) geometry.rotateY(Math.PI).translate(0, 0, 0.9);
    add(geometry, wood, 0, 0, 0, hinge);
    const inward = -side * OPENING;
    for (const y of [3, 9, 15]) add(box(OPENING - 0.6, 0.7, 1.3), gold, inward / 2, y, 0.45, hinge);
    for (const share of [0.25, 0.5, 0.75]) {
      add(box(0.18, 17, 1.05), darkStone, inward * share, 5.6, 0.45, hinge);
    }
    add(new T.TorusGeometry(1.1, 0.24, 6, 18), gold, inward * 0.82, 7, 1.3, hinge);
    group.add(hinge);
    return { hinge, side };
  });

  // Cliffs on both sides, so there's only one way in.
  const random = seeded(99);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const height = 15 + random() * 17 + i * 1.5;
      const rock = add(new T.IcosahedronGeometry(1, 1), i % 2 ? darkStone : stone, 0, 0, 0);
      rock.position.set(side * (22 + i * 13), height * 0.2, -4 - random() * 10);
      rock.scale.set(11 + random() * 5, height, 9 + random() * 5);
      rock.rotation.y = random() * 6;
    }
  }

  const lanterns = [-1, 1].map((side) => glow('#ffb84d', 9, side * 9.9, 13, 6.4));
  // Daylight waiting on the other side.
  const dawn = glow('#ffd9a0', 1, 0, 11, -6);
  group.add(...lanterns, dawn);

  return {
    group,
    /**
     * @param {number} open From 0, shut, to 1, wide open.
     * @param {number} time For the flicker of the lanterns.
     * @param {number} distance How far away the camera is.
     * @returns {number} How brightly the lanterns light the stone.
     */
    update(open, time, distance) {
      for (const { hinge, side } of doors) hinge.rotation.y = side * -1.75 * open;
      const flicker = 1 + 0.08 * Math.sin(time * 9) + 0.05 * Math.sin(time * 23);
      for (const lantern of lanterns) lantern.scale.setScalar(mix(8, 13, open) * flicker);
      dawn.scale.setScalar(mix(2, 62, open));
      // Gone by the time the camera gets there, or it would fill the screen and then vanish.
      dawn.material.opacity = mix(0.25, 0.75, open) * smooth(18, 85, distance);
      return mix(70, 190, open) * flicker;
    },
  };
}
