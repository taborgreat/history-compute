/** The parsed documents, typed. */
import * as raw from 'virtual:spec';
import type { ReadingLink, SpecBranch, SpecStation } from './parse';

export const branches = raw.branches as SpecBranch[];
export const specStations = raw.stations as SpecStation[];
export const readingLinks = raw.readingLinks as ReadingLink[];
export const learnOrder = raw.learnOrder;
export const readingMarkdown = raw.readingMarkdown;
