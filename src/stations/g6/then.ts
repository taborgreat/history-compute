/** G6's Then panel: the history, every simplification, and the sources. */
import type { StationThen } from '../../contracts/station';

export const THEN: StationThen = {
  notes: [
    'In late 1972 Marc Rochkind, at Bell Labs in a group writing programs for the telephone companies, designed SCCS with D. A. Nowitz and wrote the first version on an IBM System/370 under OS/MVT in SNOBOL4 (compiled by SPITBOL): "coded, debugged, and tested by one person in less than three months". "I\'m sure I had it running in SNOBOL4 in a day or two," he wrote of the retrieval algorithm in 2015.',
    'In the fall of 1973 the decision was taken to build a new SCCS "on a PDP 11/45 under UNIX" for the Programmer\'s Workbench; Rochkind "redesigned the whole system and rewrote it in C for UNIX". It came to Unix users with PWB/UNIX (1977), whose release 4 of SCCS (installed February 1977) changed the s-file from binary to the ASCII form shown here. It never shipped with research Unix; it went on with System III and System V, and BSD.',
    'Every version of a file lives in one s-file: the delta table (who made each version, when, why, and how many lines it inserted, deleted and left), and the body, where every line any version ever had sits once, inside ^AI n … ^AE n (inserted by delta n) and ^AD n … ^AE n (deleted by delta n) control lines. "The accessing algorithm allows any level to be reached in essentially equal time, by applying deltas in parallel during a single pass over the file" (Rochkind 1975).',
    'get -e checks a version out for editing and writes a line to the p-file (old SID, new SID, user, date); a second get -e of the same version is refused, "ERROR [../s.note]: being edited: `1.2 1.3 ann 77/06/01 09:12:04\' (ge17)", until delta has added the change and taken the line away. help ge17 explains: "You can\'t do a get with an -e argument because someone else already did and hasn\'t made a delta yet."',
  ],
  simplifications: [
    'SCCS runs on the Unix system born at G5 (src/systems/unix), on PWB/UNIX as the Sixth Edition with SCCS added; PWB\'s own shell extensions are not modelled (the commands typed here work in both).',
    "The commands are those of PWB/UNIX 1.0 (1977): admin (-i, -n), get (-e, -r, -p, -k, -s), delta (-y, -r, -s, -n), prt, help; and System III's prs (1980), which PWB 1.0 did not have (it had prt). get -e prints as PWB 1.0 did, without System III's \"new delta\" line. The errors are SCCS's own words and codes (from get.c, delta.c, admin.c and the common routines) for the cases these commands meet, and help prints PWB's /usr/lib/help entries word for word (only the entries for those messages are on the machine). get -e of an old version makes a branch delta (1.2 becomes 1.2.1.1 once 1.3 exists), as newsid() did. MRs, the flags (j, b, floor, ceiling and the rest), the list of users allowed, -i and -x lists, cutoff dates, removed deltas, rmdel and comb, and the z-file lock are not modelled.",
    'The s-file is written exactly as release 4 wrote it (^A lines, the delta table newest first, the body, the checksum of every byte after the first line, modulo 65536); the example in the 1977 SCCS/PWB User\'s Manual comes out byte for byte. delta finds the change with a longest-common-subsequence diff (the real one ran bdiff, which ran diff), so where several changes are equally short it may choose differently.',
    'The ID keywords (%I%, %M%, %G%, %U%, %Z%) are filled in by get; the others are not. Files are read and written through the machine\'s system calls; SCCS\'s instruction counts are estimates.',
    'The terminals are Teletype Model 33s (the carried part from A7), so the letter is typed and kept in small letters and printed in capitals; PWB sites used a mix of terminals, faster ones too. The Model 33 has no backquote: in upper-case mode the driver prints SCCS\'s ` as \\\'.',
    'The people (ann, bob), the letter, its history before today (1.1 on 30 May, 1.2 on 31 May) and the project directory are made up; the date is an illustrative day in 1977.',
  ],
  sources: [
    'M. J. Rochkind, "The Source Code Control System", IEEE Transactions on Software Engineering SE-1(4), December 1975, pp. 364–370 (the IBM 370 and PDP-11 versions, the deltas applied in one pass, the lock).',
    'M. J. Rochkind, "The Source Code Control System: a retrospective", IEEE Transactions on Software Engineering 51(3), 2025; and his message to the TUHS mailing list, November 2015 (SNOBOL4, OS/360, the single-pass algorithm).',
    'L. E. Bonanni and A. L. Glasser, SCCS/PWB User\'s Manual, in Documents for the PWB/UNIX Time-Sharing System, Edition 1.0, October 1977: admin, get, delta, the s-file and p-file, the example.',
    'PWB/UNIX 1.0 SCCS sources (sccs4: get.c, delta.c, admin.c, prt.c, putline.c, setup.c, rdmod.c) and manual pages sccsfile(V), get(I), delta(I), admin(I), and /usr/lib/help (TUHS); PWB information bulletin PY-77-05 (release 4, February 1977).',
    'System III SCCS sources and the SCCS User\'s Guide (L. E. Bonanni and C. A. Salemi, 1979; TUHS): prs, the j flag, "new delta".',
    'T. A. Dolotta, R. C. Haight and J. R. Mashey, "UNIX Time-Sharing System: The Programmer\'s Workbench", Bell System Technical Journal 57(6), 1978.',
  ],
};
