// Why a pair of series might be regressed on each other (ROADMAP.md M3.3: worked examples
// explain why the variables were chosen). The explanation comes from the shared relationship
// knowledge in relationships.js (DECISIONS.md D-036): mechanical links (one series built from
// the other) are flagged, and a pair with no established mechanism gets an honest generic note
// rather than an invented story.
import { relationshipFor } from './relationships.js';

// { text, mechanical, generic } for the pair, whichever is y and which is x.
export function pairRationale(a, b) {
    const relationship = relationshipFor(a, b);
    return { text: relationship.summary, mechanical: relationship.mechanical, generic: relationship.generic };
}

// Worked examples, each a complete Analysis-page query (ROADMAP.md M3.3).
export const WORKED_EXAMPLES = Object.freeze([
    { query: '?s=us2y,usdjpy&p=5y&f=w&t=levels', label: 'USD/JPY on the US 2-year yield (weekly, 5 years): rates and FX' },
    { query: '?s=us2y,us10y&p=5y&f=w&t=levels', label: 'US 10-year on US 2-year yields (weekly, 5 years): a curve beta' },
    { query: '?s=us10y,usdbroad&p=10y&f=d&t=levels', label: 'Broad dollar on the US 10-year yield (daily, 10 years): significant but small' }
]);
