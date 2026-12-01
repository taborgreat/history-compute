/**
 * G2's two programs, written for this bench in the PDP-1's own instructions
 * (assembled by src/systems/cpu/machines/pdp1-asm.ts). Neither is a copy of a
 * 1962 program:
 *
 *  - TYPEWRITER: what you type is on the scope at once (the idea of Steve
 *    Piner's Expensive Typewriter, 1962, not its code). The typewriter is on
 *    the sequence break: a key interrupts, the break routine files its code;
 *    the main loop draws the whole text, dot by dot, over and over.
 *  - ORBIT: a star with inverse-square gravity and a small rocket steered from
 *    control box 1 (turn left, turn right, thrust; the button puts it back at
 *    the start). One step of the motion per frame, in fixed point, with the
 *    multiply-divide option; a trail of where it has been. (An original
 *    demonstration of Spacewar!'s techniques, not the game.)
 *
 * The source is generated here so its tables (the 5 × 7 font, the sine table,
 * the rocket's outline) are written out as the octal words a programmer
 * would have punched.
 */
import { CONCISE, glyphWords } from './font';

export const START = 0o200;

const o = (n: number): string => Math.abs(Math.trunc(n)).toString(8);
/** A number as MACRO would read it: octal, a minus sign for negatives (assembled to the ones' complement). */
const s = (n: number): string => (n < 0 ? `-${o(n)}` : o(n));
/** A display coordinate (points, −511..511) as an AC/IO word: the point number in bits 0–9. */
const disp = (points: number): string => s(points * 256);

// --- the typewriter program -------------------------------------------------------------------------
/** Layout on the Type 30, in display points (1,024 across 9¼ inches). */
export const TYPE_LAYOUT = { dot: 8, advance: 48, lineHeight: 80, left: -500, top: 440, perLine: 21, bufferWords: 128 } as const;

export function typewriterSource(): string {
  const L = TYPE_LAYOUT;
  const dots: string[] = [];
  for (let k = 0; k < 35; k++) {
    const r = Math.floor(k / 5);
    const c = k % 5;
    dots.push(
      `        sma             / row ${r + 1}, column ${c + 1}: is this dot lit? (the bit in AC bit 0)`,
      `        jmp .+10        / no`,
      `        dac sa          / yes: keep the bits`,
      `        dio sb`,
      `        lac x${c}            / its place`,
      `        lio y${r}`,
      `        dpy-i           / plot it, and go on while the display settles`,
      `        lac sa`,
      `        lio sb`,
      `        rcl 1s          / the next dot's bit into AC bit 0`,
    );
  }
  const font: string[] = [];
  for (let upper = 0; upper < 2; upper++)
    for (let code = 0; code < 64; code++) {
      const ch = CONCISE[code]?.[upper] ?? '';
      const [w1, w2] = glyphWords(ch || ' ');
      font.push(`        ${o(w1)}`, `        ${o(w2)}           / ${upper ? 'upper' : 'lower'} ${o(code).padStart(2, '0')}${ch ? ` ${ch}` : ''}`);
    }
  return `/ the typewriter program, written for this bench: what you type is on the scope at once.
/ the typewriter is on the sequence break; the main loop draws the text over and over.

3/
        jmp brk         / a sequence break comes here

${o(START)}/
go,     lac kbuf        / no text yet
        dac tp
        dzm cas         / lower case
        dzm frm
        esm             / let the typewriter interrupt
fr,     jsp txt         / draw everything once: one frame
        idx frm         / frames drawn (the bench counts them)
        jmp fr

/ a key was struck. the break saved AC in 0, PC in 1, IO in 2.
brk,    clf 1
        tyi             / its six-bit code into IO
        dio ch
        lac ch
        sas k74         / upper case?
        jmp b1
        law 100
        dac cas
        jmp bx
b1,     sas k72         / lower case?
        jmp b2
        dzm cas
        jmp bx
b2,     sas k75         / backspace: take the last character back
        jmp b3
        lac tp
        sas kbuf
        jmp b21
        jmp bx
b21,    sub kone
        dac tp
        jmp bx
b3,     sas k77         / carriage return: kept as itself, a new line
        jmp b4
        jmp b6
b4,     sas k36         / tab: a space
        jmp b5
        cla
b5,     ior cas         / the code, plus 100 in upper case
b6,     dac bc
        lac tp
        sas kend        / room for it?
        jmp b7
        jmp bx
b7,     lac bc
        dac i tp        / at the end of the text
        idx tp
bx,     lac 0           / back to the main program
        lio 2
        jmp i 1

/ draw the text, a line at a time
txt,    dap tx
        lac kbuf
        dac qp
        lac kx0
        dac cx
        lac ky0
        dac ly
        jsp row
        law i ${o(L.perLine)}
        dac lc
t1,     lac qp          / all drawn?
        sad tp
        jmp t9
        lac i qp        / the next character
        dac c
        idx qp
        lac c
        sas k77         / carriage return: a new line
        jmp t2
        jmp t8
t2,     jsp chr         / draw it and move along
        isp lc          / is the line full?
        jmp t1
t8,     lac kx0         / a new line
        dac cx
        lac y0
        sub klh
        dac ly
        jsp row
        law i ${o(L.perLine)}
        dac lc
        jmp t1
t9,     jsp cur         / the cursor
tx,     jmp .

/ the seven row heights of a line, from its top (ly)
row,    dap rx
        lac ly
        dac y0
        sub kdy
        dac y1
        sub kdy
        dac y2
        sub kdy
        dac y3
        sub kdy
        dac y4
        sub kdy
        dac y5
        sub kdy
        dac y6
rx,     jmp .

/ the cursor: three dots under the next place
cur,    dap cux
        lio y6
        lac cx
        dpy
        add kdx
        dpy
        add kdx
        dpy
cux,    jmp .

/ one character (code in c) at cx: 35 dots from its two words in the table
chr,    dap chx
        lac cx          / the five column places
        dac x0
        add kdx
        dac x1
        add kdx
        dac x2
        add kdx
        dac x3
        add kdx
        dac x4
        lac cx          / and the next character's place
        add kadv
        dac cx
        lac c           / its words: fnt + 2 x code
        and k177
        sal 1s
        add kfnt
        dap g1
        add kone
        dap g2
g1,     lac .
g2,     lio .
${dots.join('\n')}
chx,    jmp .

/ constants
kbuf,   buf
kend,   buf+${o(L.bufferWords)}
kfnt,   fnt
kone,   1
k36,    36
k72,    72
k74,    74
k75,    75
k77,    77
k177,   177
kdx,    ${disp(L.dot)}
kdy,    ${disp(L.dot)}
kadv,   ${disp(L.advance)}
klh,    ${disp(L.lineHeight)}
kx0,    ${disp(L.left)}
ky0,    ${disp(L.top)}

/ variables
tp,     0               / the end of the text (the next free place)
qp,     0               / the character being drawn
cas,    0               / 100 in upper case
ch,     0
bc,     0
c,      0
lc,     0
frm,    0
cx,     0
ly,     0
sa,     0
sb,     0
x0,     0
x1,     0
x2,     0
x3,     0
x4,     0
y0,     0
y1,     0
y2,     0
y3,     0
y4,     0
y5,     0
y6,     0

/ the text: one word a character
${o(0o2000)}/
buf,    0
${o(0o2200)}/
/ the character table: two words a character, lower case 00-77 then upper case 00-77
fnt,
${font.join('\n')}
        start go
`;
}

// --- the orbit program -----------------------------------------------------------------------------------
/** The physics, in the program's fixed point. Positions: display points × 256. Velocities: points × 8192 a frame. */
export const ORBIT = {
  /** k = GM in points³/frame²; the program divides K' = 2048 k by r²/4. */
  k: 1000,
  startX: -300,
  /** Heading in 1/1024 turn; 256 points up the screen. */
  startHeading: 256,
  turnPerFrame: 4,
  /** Thrust, velocity units a frame (points × 8192 per frame²). */
  thrust: 100,
  /** Too close to the star: r² (in half-points²) below this is a crash: 16 points. */
  crashR2: 64,
  edge: 500,
  trail: 64,
  trailEvery: 16,
} as const;

/** The rocket's outline, my own: (forward, side) in units of 7 points; the last two are the flame. */
export const ROCKET: readonly (readonly [number, number])[] = [
  [4, 0],
  [2, 1],
  [2, -1],
  [-1, 1],
  [-1, -1],
  [-2, 2],
  [-2, -2],
  [-3, 0],
  [-4.2, 0],
];

export function orbitSource(): string {
  const K = 2048 * ORBIT.k;
  const kh = Math.floor(K / 2 ** 17);
  const kl = (K % 2 ** 17) * 2;
  const sine: string[] = [];
  for (let k = 0; k < 80; k++) sine.push(`        ${s(Math.round(Math.sin((2 * Math.PI * k) / 64) * 131071))}${k % 8 === 0 ? `      / ${k}/64 turn` : ''}`);
  const unit = 7 * 256;
  const rho: string[] = [];
  const phi: string[] = [];
  for (const [a, b] of ROCKET) {
    rho.push(`        ${o(Math.round(unit * Math.hypot(a, b)))}`);
    phi.push(`        ${o(((Math.round((Math.atan2(b, a) / (2 * Math.PI)) * 64) % 64) + 64) % 64)}`);
  }
  return `/ the orbit program, written for this bench: a star with inverse-square gravity,
/ and a rocket steered from control box 1 (iot 11: bit 0 turn left, bit 1 turn right,
/ bit 2 thrust, bit 3 back to the start). one step of the motion per frame.

${o(START)}/
go,     dzm frm
        dzm crs
        dzm nrs
        jsp new         / the rocket at its start
fr,     jsp ctl         / the control box
        jsp grv         / the star's pull, and the move
        jsp drw         / star, trail, rocket
        idx frm         / frames (the bench counts them)
        jmp fr

/ the rocket at its start: at rest, pointing up the screen
new,    dap nwx
        lac ksx
        dac sx
        dzm sy
        dzm vx
        dzm vy
        lac khd
        dac hd
        dzm rr
        idx nrs         / starts (the bench counts them)
        law tx          / the trail, all at the start
        dap nw1
        law ty
        dap nw2
        law i ${o(ORBIT.trail)}
        dac dc
nw0,    lac sx
nw1,    dac .
nw2,    dzm .
        idx nw1
        idx nw2
        isp dc
        jmp nw0
        law tx
        dac tp
        law i ${o(ORBIT.trailEvery)}
        dac tc
nwx,    jmp .

/ the control box
ctl,    dap ctx
        cli
        iot 11          / the box's switches into IO
        dio cw
        lac cw
        sma             / bit 0: turn left
        jmp c1
        lac hd
        add ktn
        and k1777
        dac hd
c1,     lac cw
        ral 1s
        sma             / bit 1: turn right
        jmp c2
        lac hd
        sub ktn
        and k1777
        dac hd
c2,     dzm thr
        lac cw
        ral 2s
        sma             / bit 2: thrust along the heading
        jmp c3
        idx thr
        lac hd
        sar 4s          / the heading's place in the sine table
        add ksin
        dap ts
        add k20         / cosine: a quarter turn on
        dap tcs
        lac kth
tcs,    mul .           / thrust x cos
        add vx
        dac vx
        lac kth
ts,     mul .           / thrust x sin
        add vy
        dac vy
c3,     lac cw
        ral 3s
        sma             / bit 3: back to the start
        jmp ctx
        jsp new
ctx,    jmp .

/ gravity: a = k / d^2 toward the star, in fixed point; then move one frame
grv,    dap grx
        lac sx
        sar 9s          / u: x in half-points
        dac u
        mul u
        scr 1s          / u^2 into IO
        dio r2
        lac sy
        sar 9s
        dac w
        mul w
        scr 1s
        rcl 9s          / (swap AC and IO)
        rcl 9s
        add r2
        dac r2          / r^2 = u^2 + w^2
        sub kcr
        spa             / too close to the star?
        jmp crash
        lac rr          / r: Newton's square root, from last frame's r
        sza
        jmp g1
        law 200
g1,     dac rr
        law i 4
        dac gc
g2,     cla
        lio r2
        scl 1s          / r^2 as a dividend
        div rr          / r^2 / r
        jmp crash
        add rr
        sar 1s          / (r + r^2/r) / 2
        dac rr
        isp gc
        jmp g2
        lac kh          / f = K / r^2
        lio kl
        div r2
        jmp crash
        dac f
        lac f           / the pull along x: -f u / r
        mul u
        div rr
        jmp crash
        cma
        add vx
        dac vx
        lac f           / and along y
        mul w
        div rr
        jmp crash
        cma
        add vy
        dac vy
        lac vx          / move: one frame
        sar 5s
        add sx
        dac sx
        lac vy
        sar 5s
        add sy
        dac sy
        lac sx          / off the screen?
        spa
        cma
        sub ked
        spa
        jmp g3
        jmp gone
g3,     lac sy
        spa
        cma
        sub ked
        spa
        jmp g4
        jmp gone
g4,     isp tc          / every ${ORBIT.trailEvery}th frame, a trail point
        jmp grx
        law i ${o(ORBIT.trailEvery)}
        dac tc
        lac tp
        dap tw1
        add kntr
        dap tw2
        lac sx
tw1,    dac .
        lac sy
tw2,    dac .
        idx tp
        sas kte
        jmp grx
        law tx
        dac tp
grx,    jmp .
crash,  idx crs         / into the star: start again
        jsp new
        jmp grx
gone,   idx out         / off the screen: start again
        jsp new
        jmp grx

/ draw: the star, the trail, the rocket
drw,    dap drx
        cla             / the star: five bright points
        cli
        dpy 300
        lac kst
        dpy 300
        lac kmst
        dpy 300
        cla
        lio kst
        dpy 300
        lio kmst
        dpy 300
        law tx          / the trail, dim
        dap dt1
        law ty
        dap dt2
        law i ${o(ORBIT.trail)}
        dac dc
dt1,    lac .
dt2,    lio .
        dpy 500
        idx dt1
        idx dt2
        isp dc
        jmp dt1
        lac hd          / the rocket: each point at (rho, phi + heading)
        sar 4s
        dac hi
        law rho
        dap sp2
        law phi
        dap sp1
        law i 7         / seven points, or nine with the flame while thrusting
        dac dc
        lac thr
        sza i
        jmp sp1
        law i 11
        dac dc
sp1,    lac .
        add hi
        and k77
        add ksin
        dap ps
        add k20
        dap pc
sp2,    lac .
        dac ro
pc,     mul .           / rho cos
        add sx
        dac px
        lac ro
ps,     mul .           / rho sin
        add sy
        dac py
        lio py
        lac px
        dpy 200
        idx sp1
        idx sp2
        isp dc
        jmp sp1
drx,    jmp .

/ constants
ksx,    ${s(ORBIT.startX * 256)}
khd,    ${o(ORBIT.startHeading)}
ktn,    ${o(ORBIT.turnPerFrame)}
k1777,  1777
k77,    77
k20,    20
ksin,   sin
kth,    ${o(ORBIT.thrust)}
kcr,    ${o(ORBIT.crashR2)}
kh,     ${o(kh)}            / K' = ${K} as a dividend: high part
kl,     ${o(kl)}        / and low part, shifted left one
ked,    ${o(ORBIT.edge * 256)}
kntr,   ${o(ORBIT.trail)}
kte,    tx+${o(ORBIT.trail)}
kst,    ${disp(10)}
kmst,   ${disp(-10)}

/ variables
sx,     0               / position: points x 256
sy,     0
vx,     0               / velocity: points x 8192 a frame
vy,     0
hd,     0               / heading: 1/1024 turn
hi,     0
thr,    0
cw,     0
u,      0
w,      0
r2,     0
rr,     0
gc,     0
f,      0
tc,     0
tp,     0
dc,     0
ro,     0
px,     0
py,     0
frm,    0
crs,    0
out,    0
nrs,    0

/ the rocket's outline: distance (position units) and direction (1/64 turn)
rho,
${rho.join('\n')}
phi,
${phi.join('\n')}

/ sines of k/64 of a turn, k = 0..79 (the cosine is 16 places on)
sin,
${sine.join('\n')}

/ the trail: 64 places for x, then 64 for y
${o(0o1500)}/
tx,     0
${o(0o1600)}/
ty,     0
        start go
`;
}
