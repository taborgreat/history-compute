/**
 * The punched card: a carried part (spec 1.3), born at C1 (Jacquard's loom,
 * 1804), the same object at C3 (Hollerith's 1890 census), C4 (IBM's
 * unit-record machines) and F3 (the programmer's deck). Its PartSpec is
 * 'punched-card' in src/parts/registry.ts; the punch and the reader are
 * 'card-punch' and 'card-reader' in ./spec.ts. Import the model from here, the
 * look from './view':
 *
 *   import { PunchedCard, CardDeck, CardPunch, CardReader, IBM_80, jacquardFormat } from '../../parts/punched-card';
 *   import { CardView, DeckView, ChainView, buildPunchView, buildReaderView } from '../../parts/punched-card/view';
 *
 * FORMATS (./formats.ts) — where the holes may be, the card's real size, its face
 *   jacquardFormat({ hooks, depth = 8 })   a loom card: `depth` positions across (eight in every
 *                                          Jacquard machine), ceil(hooks / depth) "short rows" along;
 *                                          peg and lacing holes; French index (Posselt 1888)
 *   hollerithFormat({ rows, cols, lengthMm, widthMm, pitchMm, marginMm, holeMm, name })
 *                                          round holes, every position its own meaning: places pitchMm
 *                                          square (default 1/4 in), centred unless marginMm says
 *   HOLLERITH_1890                         Hollerith's own (1894): 288 places 1/4 in square, 12 × 24,
 *                                          on a 6 5/8 × 3 1/4 in card
 *   IBM_80                                 80 columns × 12 rows (12, 11, 0 … 9), rectangular holes,
 *                                          7 3/8 × 3 1/4 in, exact ANSI X3.21 positions
 *   IBM_ROWS, IBM_NINE_EDGE_FIRST          the IBM row names; the order rows pass a reader's brushes
 *   Positions are (row, col): row across the short side (0 at the top edge), col along the long
 *   side. Position index = col × rows + row (on a loom card, the hook number).
 *
 * PunchedCard(format, label?)
 *   has(r, c) · hasAt(i) · punch(r, c) · patch(r, c) (cover a wrong hole) · set(r, c, on)
 *   column(c) / row(r) (punched positions) · pattern() (all positions) · count · clone()
 *   punchedCount, patches, version (bumped on every change), changed (Emitter)
 *   PunchedCard.ibm('HELLO', '029')  an IBM card punched in the card code (src/codes/card.ts)
 *   card.ibmText('029')              read it back · card.ibmColumn(c) → punch names [12, 1]
 *
 * CardDeck({ laced?, loop? })        cards in order: a deck, or a Jacquard chain (laced; loop = endless)
 *   at(i) (a looped chain wraps) · add · addAll · remove · replace · move(from, to) · swap ·
 *   reverse · reorder(order) · clear · setLoop · length · holes · version · changed
 *
 * CardPunch(sim, { mode, strokeUs, moveUs, loadUs })     on the sim clock
 *   mode 'hole' (hand punch, pantograph) · 'line' (a column a stroke: keypunch, piano machine) ·
 *   'card' (whole card a stroke: repeating machine)
 *   cut(card, [[r, c], …], done?)  load a card, punch it, hand it over (queued, in order)
 *   punchHole(card, r, c) · punchColumn(card, c, rows) (a keystroke) · cancel()
 *   head (Motion 0 up → 1 through), aimRow/aimCol (Motions), card (in the punch), idle, queued
 *   punched (Emitter per stroke), cardDone (Emitter), counts: holes, strokes, cards
 *
 * CardReader(sim, { mode, senseUs, cycleUs, rowOrder?, travelUs? })  on the sim clock
 *   mode 'all-at-once' (Jacquard's needles, Hollerith's pins) · 'row-by-row' (IBM's brushes;
 *   rowOrder IBM_NINE_EDGE_FIRST): rowSensed fires per row at its moment in the cycle
 *   read(card, done?) sense one card now (it moves `travel` on one card itself, over travelUs,
 *   default 0.4 × senseUs, unless the card was fed already) · run(deck, { from, count, onCard,
 *   onEnd }) feed a deck at one card per cycleUs (60e6 / cards a minute) · stop()
 *   remaining: the run's cards not yet read (Infinity for an endless chain; kept after stop())
 *   sensed (Emitter: card, holes[], t) · rowSensed · deckOut · pins (Motion) · travel (Motion) ·
 *   current · last · count
 *
 * VIEWS (./view.ts): CardView (any format, real holes, optional rings round positions; face
 * options: `text` writes on the card, printed along an IBM card's top edge a character a column
 * or in ink across any other card; `label: true` writes its label on any card), DeckView (a stack
 * on the table; `face` for its top card), ChainView (cards posed along your own path),
 * buildPunchView (die and stripper plates, a punch over the aimed hole), buildReaderView ('pins'
 * or 'brushes'). Every view tags itself for the Inside lens ('punched-card', 'card-punch',
 * 'card-reader').
 *
 * What it does not do (each station adds its own): the Jacquard head's hooks and griffe (C1's
 * loom), Hollerith's mercury cups and counters (C3), IBM plugboards and counters (C4), a
 * keypunch's keyboard, feed and registration (F3). Timings are passed in: each station names
 * its machine's real speed and its source.
 */
export * from './formats';
export * from './model';
