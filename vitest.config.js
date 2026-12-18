import { defineConfig } from 'vitest/config';

// Development-only test configuration. Excluded from the published site by _config.yml.
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['test/**/*.test.js'],
        setupFiles: ['test/setup-katex.js'],
        restoreMocks: true,
        // Whole-page rendering tests (jsdom plus KaTeX) take about a second alone, but several
        // times longer when every file runs in parallel; 5 s, the default, made them flaky.
        testTimeout: 20000
    }
});
