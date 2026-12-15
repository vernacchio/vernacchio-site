// Pages load KaTeX as a classic script that defines globalThis.katex (markets/js/ui/math.js).
// The tests do the same with the npm copy, which test/math.test.js checks is identical to lib/katex.
import katex from 'katex';

globalThis.katex = katex;
