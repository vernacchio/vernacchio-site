import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readProjectFile } from './fixtures.js';

// Social preview card (ROADMAP.md Part B, W-11): the tags must point at a real
// image in the repository with the dimensions they declare.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const page = new DOMParser().parseFromString(readProjectFile('index.html'), 'text/html');
const meta = (selector) => page.querySelector(selector)?.getAttribute('content');

describe('social preview image', () => {
    it('points og:image and twitter:image at the card on vernacchio.live', () => {
        const url = 'https://vernacchio.live/images/vernacchio-preview.png';
        expect(meta('meta[property="og:image"]')).toBe(url);
        expect(meta('meta[name="twitter:image"]')).toBe(url);
        expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image');
    });

    it('declares the real dimensions of the committed PNG', () => {
        const png = readFileSync(join(ROOT, 'images/vernacchio-preview.png'));
        expect(png.subarray(1, 4).toString()).toBe('PNG');
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
        expect(meta('meta[property="og:image:width"]')).toBe('1200');
        expect(meta('meta[property="og:image:height"]')).toBe('630');
    });
});
