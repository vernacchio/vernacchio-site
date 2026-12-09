import { describe, expect, it } from 'vitest';
import { readProjectFile } from './fixtures.js';

// Guards DECISIONS.md D-009 / D-013: development files must never be published by GitHub Pages.
const config = readProjectFile('_config.yml');
const excluded = config
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*-\s*(.+?)\s*$/))
    .filter(Boolean)
    .map((match) => match[1]);

describe('_config.yml', () => {
    it.each([
        'CLAUDE.md',
        'package.json',
        'package-lock.json',
        'node_modules',
        'test',
        'vitest.config.js'
    ])('excludes %s from the published site', (name) => {
        expect(excluded).toContain(name);
    });
});
