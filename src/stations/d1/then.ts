/** D1's Then panel: how Boole's algebra differed from today's, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'George Boole, a schoolmaster at Lincoln who became the first professor of mathematics at Queen’s College, Cork, published The Mathematical Analysis of Logic in 1847 and An Investigation of the Laws of Thought in 1854. He wrote classes as letters and reasoning as equations: xy for the things that are both x and y, 1 − x for the things that are not x, 1 for the universe and 0 for nothing. His law special to logic was x² = x (taking a class twice gives the same class), from which he drew x(1 − x) = 0: nothing is both x and not x.',
    'Boole’s algebra was not today’s Boolean algebra. His + joined two classes only when they had nothing in common: x + y meant "the x’s and the y’s" only if no x is a y; otherwise the sum was uninterpretable (here it reaches 2). So "x or y", where both may be true, he wrote x + y(1 − x). Subtraction was allowed only of a part from its whole. He worked his equations as ordinary algebra on 0 and 1, let uninterpretable steps appear in the middle of a calculation, and read the result by his "development": expanding the expression over its constituents (xy, x(1 − y), …), each with a coefficient.',
    'In 1863 William Stanley Jevons wrote to Boole that + should be the inclusive or, so that x + x = x; Boole would not accept it. Jevons published his system in Pure Logic (1864), and Charles Sanders Peirce reached the same change on his own (1867). Peirce and Ernst Schröder built the algebra of logic further, and Edward Huntington gave it postulates in 1904. That algebra, with AND, OR and NOT on 0 and 1, is what Shannon applied to relay circuits in 1937 (D2).',
    'The routing rule on the board is today’s algebra, (L + M)·C′. In Boole’s own notation the rule reads (l + m)(1 − c), and his + is fair here, because no telegram is for Lyon and Marseille at once (lm = 0): set the board to Boole’s notation and the impossible row is the one that sums to 2.',
  ],
  simplifications: [
    'Letters are single capitals (L for "the city is Lyon"); the board has room for four of them, sixteen rows. Today’s notation is the default; Boole’s is offered beside it.',
    'The simplification works in today’s algebra: it writes the expression as a sum of products (exclusive or written out, De Morgan, the distributive law), tidies it (idempotence, complement, absorption, combining x·y + x·y′), finds the cheapest sum of products by the consensus theorem (checked against Quine and McCluskey’s method), and factors out common letters if that is shorter. These are later methods than Boole’s; each step names the law it used.',
    'Boole’s development is shown only as its result: the coefficient of each constituent, found by putting 0 or 1 for each letter. His own book also handled division and coefficients like 0/0 and 1/0 when solving equations; the board does not solve equations.',
    'The clerk’s pace is assumed: a second and a half to write a row’s letters and two seconds for each worked column (eight rows of the routing rule take about a minute), four seconds to read a telegram’s address and the clock, three to look up a row already worked.',
    'The office, its lines and its hours (the south line’s offices open at 8 and close at 9 in the evening) are a scenario made up to carry the routing rule, not a particular office. The operator sends in International Morse at 15 words a minute on a simple line circuit; French lines of Boole’s years were worked largely with the Foy–Breguet needle telegraph, and the far office is not on the bench.',
  ],
  sources: [
    'George Boole, The Mathematical Analysis of Logic, Being an Essay towards a Calculus of Deductive Reasoning (Cambridge: Macmillan, Barclay, and Macmillan; London: George Bell, 1847).',
    'George Boole, An Investigation of the Laws of Thought, on Which Are Founded the Mathematical Theories of Logic and Probabilities (London: Walton and Maberly, 1854): classes as letters, 1 − x, x² = x, x(1 − x) = 0, development over constituents.',
    'Stanley Burris and Javier Legris, "The Algebra of Logic Tradition", Stanford Encyclopedia of Philosophy: Boole’s + defined only for disjoint classes, subtraction only of a subclass, otherwise "uninterpretable"; Jevons’s letter of 1863 and Pure Logic (1864); Peirce (1867, 1880); Schröder’s Vorlesungen (1890–1905); Huntington’s postulates (1904).',
    'W. Stanley Jevons, Pure Logic, or the Logic of Quality apart from Quantity (London: Edward Stanford, 1864).',
    'Charles S. Peirce, "On an Improvement in Boole’s Calculus of Logic", Proceedings of the American Academy of Arts and Sciences 7 (1867).',
    'Edward V. Huntington, "Sets of Independent Postulates for the Algebra of Logic", Transactions of the American Mathematical Society 5 (1904).',
    'W. V. Quine, "The Problem of Simplifying Truth Functions", American Mathematical Monthly 59 (1952), and E. J. McCluskey, "Minimization of Boolean Functions", Bell System Technical Journal 35 (1956): the cheapest sum of products, used to check the board’s simplification.',
  ],
};
