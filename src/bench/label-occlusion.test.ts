/** `stage.label(…, { occlude: true })`: the ray from the camera to a label's anchor, tested without WebGL. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pointOccluded } from './stage';

function scene() {
  const root = new THREE.Group();
  // a 10 cm box standing on the table at the origin
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial());
  box.position.set(0, 0.05, 0);
  root.add(box);
  root.updateMatrixWorld(true);
  return { root, box, ray: new THREE.Raycaster() };
}

describe('stage labels that hide behind machines', () => {
  const eye = new THREE.Vector3(0, 0.05, 1); // in front of the box, at its height

  it('a label behind a box is hidden; one in front of it, above it or beside it is not', () => {
    const { root, ray } = scene();
    expect(pointOccluded(ray, eye, new THREE.Vector3(0, 0.05, -0.2), [root])).toBe(true);
    expect(pointOccluded(ray, eye, new THREE.Vector3(0, 0.05, 0.2), [root])).toBe(false);
    expect(pointOccluded(ray, eye, new THREE.Vector3(0, 0.2, -0.2), [root])).toBe(false);
    expect(pointOccluded(ray, eye, new THREE.Vector3(0.2, 0.05, -0.2), [root])).toBe(false);
  });

  it('a label anchored on the box’s own front face is not hidden by that face', () => {
    const { root, ray } = scene();
    expect(pointOccluded(ray, eye, new THREE.Vector3(0, 0.05, 0.05), [root])).toBe(false);
    expect(pointOccluded(ray, eye, new THREE.Vector3(0, 0.05, 0.045), [root])).toBe(false);
  });

  it('what you can see through does not hide it: an invisible object, glass, a part left out (a casing ghosted in Inside)', () => {
    const behind = new THREE.Vector3(0, 0.05, -0.2);
    const hidden = scene();
    hidden.box.visible = false;
    expect(pointOccluded(hidden.ray, eye, behind, [hidden.root])).toBe(false);
    const inGroup = scene();
    const g = new THREE.Group();
    inGroup.root.add(g);
    g.add(inGroup.box);
    g.visible = false;
    inGroup.root.updateMatrixWorld(true);
    expect(pointOccluded(inGroup.ray, eye, behind, [inGroup.root])).toBe(false);
    const glass = scene();
    glass.box.material = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.3 });
    expect(pointOccluded(glass.ray, eye, behind, [glass.root])).toBe(false);
    const ghost = scene();
    expect(pointOccluded(ghost.ray, eye, behind, [ghost.root], { skip: (m) => m === ghost.box })).toBe(false);
  });
});
