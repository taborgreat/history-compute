/** M1's Then panel: the bones, what is debated about them, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'The **Lebombo bone** is a baboon fibula about 8 cm long from Border Cave, in the Lebombo Mountains on the border of South Africa and Eswatini. It carries an incomplete row of 29 notches and lies in a layer dated to about 43,000–42,000 years ago. Under the microscope its notches fall into four sets, each cut with a different edge, the fourth (three notches, widely spaced) apparently cut after the others: marks gathered over time, "arguably for notational purposes" (d’Errico et al. 2012). The bone is broken, so 29 may not have been the whole count, and reading it as a lunar month is a guess.',
    'The **Ishango bone**, found by Jean de Heinzelin in 1950 at Ishango on the Semliki River (now in the Democratic Republic of the Congo), is about 10 cm long, with a chip of quartz fixed in one end. It is about 20,000 years old (its dating has been disputed) and carries about 168 notches in three columns. De Heinzelin read arithmetic in its groups (one column holds 11, 13, 17 and 19); Alexander Marshack read a six-month lunar calendar; others think the patterns are read into it by us. It is kept at the Royal Belgian Institute of Natural Sciences in Brussels.',
    'Whether these bones are tallies at all is debated: some notched bones may be decoration, or grips. What is sure is the idea this bench shows: a mark stays after the moment that made it, and someone else can count it later.',
    'The moon keeps its own count: the mean synodic month, new moon to new moon, is 29.530589 days, so a full moon comes about two weeks after the first thin crescent. The bench starts on the evening that crescent first shows.',
  ],
  simplifications: [
    'Each notch takes 20 passes of the flint edge, half a second each: about ten seconds of sawing. No measured time for cutting a notch in bone was found; the figure is a guess. You can change both numbers in the Code lens.',
    'The notches are grouped in fives, as the spec asks, with a wider gap after every fifth. That is not how the Lebombo bone was cut (one row), and the Ishango bone’s groups are of many sizes. A wolf bone from Dolní Věstonice (Moravia, about 30,000 years old) was reported by Karel Absolon in 1937 to have notches in groups of five, though later accounts disagree on its count; the four strokes and a crossbar of modern tallies are a much later convention. The Code lens can cut them in one even row instead.',
    'The day is the same every day: the sun sets at six and the notch is due at nightfall, seven o’clock. The moon follows the mean synodic month exactly (the real month runs some hours longer or shorter), and on the sky behind the bench it rises about 49 minutes later each day, its height drawn simply from its age; there is no latitude, season or weather.',
    'The second person knows only what the bone shows: they take it, count it, and cut one notch at every nightfall after that until the night the moon is full. If tonight’s notch was not cut before the hand-over, the bone cannot tell them, and the count ends one short. That is the real limit of a tally, kept on purpose.',
    'You and the second person each cut with your own flint blade, as the Lebombo bone’s four sets of notches were cut with four different edges.',
    'Carrying the shared message, the bone can hold only a count: one notch per letter or digit, a wider gap between words, nothing for spaces or punctuation. The far end reads back tally marks.',
    'The bone and blades are at real size, the notches drawn half again as large as life so they can be seen from the bench; the people are figurines at the scale of the bench (so the real blade looks large in a figurine’s hand), with a flat work stone standing in for a knee or a log.',
  ],
  sources: [
    'F. d’Errico, L. Backwell, P. Villa, I. Degano, J. J. Lucejko, M. K. Bamford, T. F. G. Higham, M. P. Colombini and P. B. Beaumont, "Early evidence of San material culture represented by organic artifacts from Border Cave, South Africa", *PNAS* 109 (33): 13214–13219 (2012): the 29-notch baboon fibula, its four sets of notches, "the to-and-fro movement of a lithic cutting edge", and the layer dates.',
    'J. de Heinzelin, "Ishango", *Scientific American* 206 (6): 105–116 (1962).',
    'A. Marshack, *The Roots of Civilization* (New York, 1972): the lunar reading of the Ishango bone.',
    'A. S. Brooks and C. C. Smith, "Ishango revisited: new age determinations and cultural interpretations", *African Archaeological Review* 5: 65–78 (1987): the age of the Ishango site.',
    'Royal Belgian Institute of Natural Sciences, Brussels: the Ishango bone and its interpretations.',
    'NASA, Moon Fact Sheet (National Space Science Data Center): synodic period 29.53 days; the mean synodic month 29.530589 days.',
  ],
};
