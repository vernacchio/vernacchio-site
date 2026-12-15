import { defineConfig } from 'vitest/config';

// Development-only test configuration. Excluded from the published site by _config.yml.
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['test/**/*.test.js'],
        setupFiles: ['test/setup-katex.js'],
        restoreMocks: true
    }
});
