/** The CRT face (born at E1 as the Baby's monitor tube; the point-plotting display of G1, G2 and I2 is its other mode). */
import type { PartSpec } from '../../contracts/part';

export const spec: PartSpec = {
  id: 'crt',
  name: 'Cathode-ray tube',
  bornAt: 'e1',
  showsUpAt: ['e2', 'g1', 'g2', 'i2'],
  carried: false,
  rule: 'An electron gun in the neck of an evacuated glass tube shoots a narrow beam at the face; deflection plates steer it; where it strikes, the phosphor glows for a moment. Swept along rows, it draws a raster (the Manchester machines showed their store as rows of dots for 0 and dashes for 1); steered point to point, it plots spots that fade with the phosphor’s persistence (Whirlwind, the PDP-1, Sketchpad).',
};
