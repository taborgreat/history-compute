/**
 * The cathode-ray tube (born at E1; reused at E2, G1, G2, I2): a face the
 * beam draws on, in two modes, 'raster' (the Manchester machines' rows of dots
 * and dashes) and 'points' (point plotting with phosphor persistence).
 *
 *   import { CrtFace, PHOSPHORS } from '../../parts/crt';
 *   import { buildCrtView } from '../../parts/crt/view';
 *
 *   const face = new CrtFace(sim, { mode: 'points', phosphor: 'P7' });   // P7's afterglow time
 *   face.plot(0.2, -0.5);                                                // face units, −1..1
 *   face.plotted.on((p) => …);                                           // each spot as it is plotted
 *   const crt = buildCrtView(stage, face, { phosphor: 'P7', spotSize: 0.005, flashUs: 200 });
 *   crt.uvToFace(e.uv); crt.faceToCanvas(x, y); crt.faceToWorld(x, y); crt.worldToFace(p); crt.faceNormal();
 *
 * Phosphors (phosphor.ts): P1, P4, P7, P14 and P31 with their flash and
 * afterglow colours and times (JEDEC/EIA classes). The view paints points mode
 * with pre-drawn spots, thousands a frame.
 */
export * from './model';
export * from './phosphor';
