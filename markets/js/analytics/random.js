// Seeded pseudo-random numbers for teaching simulations (CLAUDE.md §6A: every simulation is
// seeded and shows its seed, so a result can be reproduced). Pure functions, no DOM.
//
// mulberry32: a small 32-bit generator with a period of 2^32, ample for figures of a few hundred
// points and Monte Carlo runs of a few thousand. Not for cryptography. Normal draws use the
// Box–Muller transform.

export function createRandom(seed) {
    let state = seed >>> 0;
    let spare = null;
    function uniform() {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    // A standard normal draw. Box–Muller gives two independent draws from two uniforms; the
    // second is kept for the next call. 1 − u keeps the logarithm finite (u can be 0, never 1).
    function normal() {
        if (spare !== null) {
            const value = spare;
            spare = null;
            return value;
        }
        const radius = Math.sqrt(-2 * Math.log(1 - uniform()));
        const angle = 2 * Math.PI * uniform();
        spare = radius * Math.sin(angle);
        return radius * Math.cos(angle);
    }
    return { uniform: uniform, normal: normal };
}

// An AR(1) series y_t = phi y_{t-1} + e_t, with e_t ~ N(0, sigma^2) and y_0 = start. phi = 1 is a
// random walk. Returns n values (y_1 … y_n), so the same seed and phi always give the same series.
export function simulateAr1({ phi, n, seed, sigma = 1, start = 0 }) {
    const random = createRandom(seed);
    const out = new Array(n);
    let previous = start;
    for (let index = 0; index < n; index += 1) {
        previous = phi * previous + sigma * random.normal();
        out[index] = previous;
    }
    return out;
}
