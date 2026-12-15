# KaTeX 0.19.1 (self-hosted)

Mathematical typesetting for vernacchio.live (DECISIONS.md D-026; notation convention in the shared
CLAUDE.md §6B). Copied unmodified from the npm package `katex@0.19.1` (`dist/katex.min.js`,
`dist/katex.min.css` and the `.woff2` fonts). The `.woff` and `.ttf` fallbacks named in the CSS are
omitted: every browser the site supports loads `.woff2`. MIT licence: see `LICENSE`.

To upgrade: bump the exact version in `package.json`, run `npm.cmd install`, copy the same files
from `node_modules/katex/dist/` here, update this note, and run the tests (which use the npm copy).
