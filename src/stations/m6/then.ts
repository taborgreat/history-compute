/** M6's Then panel: every simplification, named, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'Johannes Gutenberg of Mainz (about 1400–1468), trained in working metal, printed with movable metal type from about 1450: letters cast in an alloy of lead, tin and antimony from a hand mould with a struck matrix, all of one height; an oil-based ink that held to metal; and a screw press adapted from the presses of wine-makers and paper-makers. His workshop printed letters of indulgence in 1454–55, forms with blanks for the buyer’s name, and the 42-line Bible, finished by 1455: about 180 copies, some on paper and some on vellum, 1,282 pages each.',
    'Four centuries earlier, in the Qingli reign (1041–1048), the commoner Bi Sheng made movable type of fired clay, set in an iron frame on a plate spread with pine resin, wax and paper ash, warmed and pressed flat. Shen Kuo, who described it in his *Dream Pool Essays* (1088), noted that he kept two formes going, one printing while the other was set, and that "if one were to print only two or three copies, this method would be neither simple nor easy; for hundreds or thousands of copies, it was marvelously quick". With thousands of characters to cut, China mostly kept to carved wooden blocks.',
    'The press made copies exact and cheap, so a text could be checked once and trusted everywhere: printed tables of figures followed, and with them the problem that a mistake in the setting was printed a thousand times.',
  ],
  simplifications: [
    'The press works as the common hand press of the 16th–18th centuries is described (Moxon, 1683): the forme on a carriage run in and out by a rounce, a platen half the size of the forme, so two pulls of the bar print one side of a sheet, a beater with two ink balls and a puller. Gutenberg’s own press is not known in detail; whether his platen took a two-page forme in two pulls, or he printed a page at a time, is not certain. The bench prints the notice as one page in two pulls, one for each half.',
    'The press runs at 250 impressions an hour, the pressmen’s "token" reckoned an hour’s work for two men (Moxon: "ten Quires is an Hour", 240 sheets), so 14.4 s a copy. That is a later figure, and Gutenberg’s press was probably slower. How the 14.4 s splits between the steps is assumed.',
    'The compositor sets 1,000 ens an hour (3.6 s a sort, justifying included), the norm at the Cambridge University Press about 1700 (McKenzie); real daily averages there ran nearer half that. Making up and locking the page (10 minutes), distributing the type afterwards, and the boys’ round (3 km, 20 s at each door, two boys) are assumed.',
    'The case holds the capital and small Latin letters, the figures and common points; a character it has no sort for is set as the nearest (é as e) or left out. Gutenberg’s textura had some 290 sorts, with ligatures and the abbreviations scribes used; the bench uses a plain face and no abbreviations. Lines are justified by widening the spaces; there is no hyphenation.',
    'Ink is renewed for every copy and every copy prints whole; a pull on dry type would print faint. Paper is not damped, dried or perfected (printed on the back).',
    'Copying by hand is reckoned at 750 letters an hour (25 lines of about 30 letters: Donald Jackson’s pace, in Gullick 1995), the pace of M3’s copyist; spaces are not counted. A scribe could not keep it up all day: colophons and contracts give about two leaves a day.',
    'The shop is a model at about a quarter of full size; the composing stick and the printed sheets are also shown large. The notice and the town of a hundred houses are made up for the bench.',
  ],
  sources: [
    'Joseph Moxon, *Mechanick Exercises on the Whole Art of Printing* (London, 1683–84): the press, ink balls, the two pulls, the pressmen’s work ("if two men Work at the Press ten Quires is an Hour").',
    'Philip Gaskell, *A New Introduction to Bibliography* (Oxford, 1972): the hand press, the token of 250 impressions, composition and distribution.',
    'D. F. McKenzie, *The Cambridge University Press 1696–1712: A Bibliographical Study* (Cambridge, 1966): compositors’ rates (1,000 ens an hour as the norm; about half that in practice).',
    'Joseph Needham and Tsien Tsuen-Hsuin, *Science and Civilisation in China*, vol. 5 part 1, *Paper and Printing* (Cambridge, 1985), pp. 201–202: Shen Kuo on Bi Sheng’s clay type.',
    'Albert Kapr, *Johann Gutenberg: The Man and His Invention* (Scolar Press, 1996): the type, the mould, the press, the indulgences and the 42-line Bible.',
    'Copying pace: Michael Gullick, "How fast did scribes write? Evidence from Romanesque manuscripts", in L. L. Brownrigg (ed.), *Making the Medieval Book* (1995), pp. 39–58 (as at M3); J.-B. Camps, J. Randon-Furling and U. Godreau, "On the transmission of texts" (arXiv 2505.19246, 2025), supplementary table of copying speeds (about two leaves a day).',
  ],
};
