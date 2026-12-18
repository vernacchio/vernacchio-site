// What links two market series, and how a Markets desk would read it (DECISIONS.md D-036).
//
// One source of economic explanation for every pair the Analysis page can select: the
// correlation section's pair explanation and the regression's "Why this pair" note both
// come from here. Each series has a profile (what it is, how it is quoted, what a rise
// means); each pair belongs to one relationship family, whose mechanisms are labelled by
// how well established they are. Pairs with no convincing mechanism say so rather than
// receive an invented one. Pure data and functions, no DOM.

// How firmly a mechanism is established, from arithmetic to plausible story.
export const STATUS = Object.freeze({
    identity: 'By construction',
    pricing: 'No-arbitrage pricing',
    framework: 'Standard framework',
    tendency: 'Observed tendency, not a rule',
    possible: 'Possible explanation'
});

// dollar: +1 if a rise in the series means a stronger US dollar, −1 if a weaker one.
export const PROFILES = Object.freeze({
    us2y: {
        kind: 'treasury', tenor: 2, label: 'the US 2-year Treasury yield',
        what: 'The yield on two-year US government notes. It is anchored by where markets expect the Federal Reserve’s policy rate to be over the next two years, so it reacts quickly to Fed communication and to data that change that path.',
        up: 'the 2-year yield rose', down: 'the 2-year yield fell'
    },
    us5y: {
        kind: 'treasury', tenor: 5, label: 'the US 5-year Treasury yield',
        what: 'The yield on five-year Treasury notes. Still dominated by the expected path of Fed policy, with more weight on where rates settle after the current cycle.',
        up: 'the 5-year yield rose', down: 'the 5-year yield fell'
    },
    us10y: {
        kind: 'treasury', tenor: 10, label: 'the US 10-year Treasury yield',
        what: 'The benchmark long-term yield. It combines the short-term rates expected over ten years with a term premium: the extra return investors require for holding a long bond, which reflects inflation risk, uncertainty and the supply of Treasuries.',
        up: 'the 10-year yield rose', down: 'the 10-year yield fell'
    },
    us30y: {
        kind: 'treasury', tenor: 30, label: 'the US 30-year Treasury yield',
        what: 'The longest Treasury benchmark. Expected policy matters less here; inflation risk, the term premium and government borrowing matter more.',
        up: 'the 30-year yield rose', down: 'the 30-year yield fell'
    },
    us2s10s: {
        kind: 'spread', long: 'us10y', short: 'us2y', name: '2s10s', label: 'the 2s10s curve spread',
        what: 'The 10-year yield minus the 2-year yield, in basis points: the slope of the curve between the policy-sensitive front end and the long end. It is negative when the curve is inverted.',
        up: 'the curve steepened (2s10s rose)', down: 'the curve flattened (2s10s fell)'
    },
    us5s30s: {
        kind: 'spread', long: 'us30y', short: 'us5y', name: '5s30s', label: 'the 5s30s curve spread',
        what: 'The 30-year yield minus the 5-year yield, in basis points: the slope of the long end of the curve.',
        up: 'the long end steepened (5s30s rose)', down: 'the long end flattened (5s30s fell)'
    },
    us10yreal: {
        kind: 'real', label: 'the US 10-year real yield',
        what: 'The yield on 10-year Treasury Inflation-Protected Securities (TIPS), whose principal rises with US consumer prices (CPI-U). It is the return investors require after inflation: it moves with expected real policy rates and growth, and carries a liquidity premium because TIPS trade less than ordinary Treasuries.',
        up: 'the 10-year real yield rose', down: 'the 10-year real yield fell'
    },
    us10ybe: {
        kind: 'breakeven', label: '10-year breakeven inflation',
        what: 'The 10-year nominal yield minus the 10-year TIPS yield: the inflation compensation priced into Treasuries. Roughly expected inflation plus an inflation-risk premium, less the TIPS liquidity premium, so it is not a pure forecast of inflation.',
        up: 'breakeven inflation rose', down: 'breakeven inflation fell'
    },
    eurusd: {
        kind: 'fx', dollar: -1, currency: 'euro', pair: 'EUR/USD', label: 'EUR/USD',
        bank: 'the European Central Bank', yields: 'euro-area government bond yields (such as German Bunds)',
        what: 'The price of one euro in US dollars. The euro is the base currency, so a rise means the euro has strengthened and the dollar weakened.',
        up: 'the euro strengthened against the dollar (EUR/USD rose)', down: 'the dollar strengthened against the euro (EUR/USD fell)'
    },
    gbpusd: {
        kind: 'fx', dollar: -1, currency: 'pound', pair: 'GBP/USD', label: 'GBP/USD',
        bank: 'the Bank of England', yields: 'UK government bond (gilt) yields',
        what: 'The price of one pound in US dollars. Sterling is the base currency, so a rise means the pound has strengthened and the dollar weakened.',
        up: 'the pound strengthened against the dollar (GBP/USD rose)', down: 'the dollar strengthened against the pound (GBP/USD fell)'
    },
    usdjpy: {
        kind: 'fx', dollar: 1, currency: 'yen', pair: 'USD/JPY', label: 'USD/JPY',
        bank: 'the Bank of Japan', yields: 'Japanese government bond yields',
        what: 'The number of yen one US dollar buys. The dollar is the base currency, so a rise means the dollar has strengthened and the yen weakened.',
        up: 'the dollar strengthened against the yen (USD/JPY rose)', down: 'the yen strengthened against the dollar (USD/JPY fell)'
    },
    usdbroad: {
        kind: 'dollar', dollar: 1, label: 'the broad dollar index',
        what: 'The Federal Reserve’s Nominal Broad U.S. Dollar Index: the dollar’s trade-weighted value against the currencies of 26 trading partners. It is not the ICE DXY, which uses six. A rise means the dollar has strengthened on average.',
        up: 'the dollar strengthened on a trade-weighted basis', down: 'the dollar weakened on a trade-weighted basis'
    },
    wti: {
        kind: 'oil', label: 'WTI crude oil',
        what: 'The spot price of West Texas Intermediate crude in dollars a barrel, delivered at Cushing, Oklahoma: the US benchmark.',
        up: 'WTI rose', down: 'WTI fell'
    },
    brent: {
        kind: 'oil', label: 'Brent crude oil',
        what: 'The spot price of Brent crude in dollars a barrel: the seaborne North Sea benchmark against which much internationally traded oil is priced.',
        up: 'Brent rose', down: 'Brent fell'
    }
});

const NOMINAL = ['us2y', 'us5y', 'us10y', 'us30y'];
const CURRENCIES = ['eurusd', 'gbpusd', 'usdjpy'];
const DOLLAR = CURRENCIES.concat(['usdbroad']);
const US_RATES = NOMINAL.concat(['us10yreal']);
const OIL = ['wti', 'brent'];
const SPREADS = ['us2s10s', 'us5s30s'];

function inGroup(id, group) {
    return group.indexOf(id) >= 0;
}

// The pair as [first, second] if one is in groupA and the other in groupB, else null.
function split(a, b, groupA, groupB) {
    if (inGroup(a, groupA) && inGroup(b, groupB)) return [a, b];
    if (inGroup(b, groupA) && inGroup(a, groupB)) return [b, a];
    return null;
}

function mech(status, title, text) {
    return { status: status, title: title, text: text };
}

function expectSign(sign, text) {
    return { sign: sign, text: text };
}

// The relationship families, in the order they are tried. `match` returns the roles of the
// two series (or null); every other function receives those roles and the profiles.
const FAMILIES = [
    {
        id: 'curve-points',
        match: function (a, b) {
            if (!inGroup(a, NOMINAL) || !inGroup(b, NOMINAL)) return null;
            return PROFILES[a].tenor < PROFILES[b].tenor ? { short: a, long: b } : { short: b, long: a };
        },
        summary: function () {
            return 'Two points on the US Treasury curve. Rates desks estimate how many basis points one maturity has moved per basis point in another '
                + '(a “curve beta”) to see whether moves have come mainly from the front end, which tracks expected Federal Reserve policy, or from the long end, '
                + 'which also reflects growth, inflation and the term premium, and to size curve trades and hedges.';
        },
        mechanisms: function (roles) {
            const near = PROFILES[roles.long].tenor - PROFILES[roles.short].tenor <= 5;
            return [
                mech('framework', 'Shared expectations of policy', 'Any Treasury yield can be split into the average short-term rate markets expect over the bond’s life and a term premium. '
                    + 'News about the Federal Reserve’s path moves every maturity in the same direction, which is why changes along the curve are usually strongly positively correlated.'),
                mech('framework', 'Different weights on the same news', 'Shorter maturities are dominated by expected policy; longer ones carry more term premium, inflation risk and supply effects. '
                    + (near ? 'These two maturities are close together, so they share most of their drivers.' : 'These two maturities are far apart, so there is more room for them to move differently than for neighbouring maturities.')),
                mech('tendency', 'The policy cycle', 'When the Fed is expected to hold rates for a long time, the front end can become anchored while the long end keeps moving on growth, inflation and supply news. '
                    + 'Correlations between short and long maturities tend to be lower in such periods.')
            ];
        },
        expected: function () { return expectSign(1, 'Positive, and usually strong.'); },
        otherFactors: function () { return ['the term premium', 'Treasury supply and auction sizes', 'inflation risk', 'flight-to-quality demand for particular maturities']; },
        desk: function (roles, p) {
            return {
                uses: [
                    'Curve trades. Steepeners and flatteners are positions on two maturities moving differently; the correlation shows how much of each move is shared.',
                    'Hedging. A position in one maturity is often hedged with another, and the hedge is only as good as the co-movement.',
                    'Reading the move. Rates desks classify days as bull or bear (yields falling or rising) and steepening or flattening, depending on which end leads.'
                ],
                questions: [
                    'Are moves along the curve mostly parallel, or is one end doing the work?',
                    'Has an on-hold Fed anchored the ' + PROFILES[roles.short].tenor + '-year, weakening its link to the ' + PROFILES[roles.long].tenor + '-year?',
                    'If the correlation has fallen, is the long end moving on term premium or supply rather than on policy?'
                ]
            };
        }
    },
    {
        id: 'spread-leg',
        mechanical: true,
        match: function (a, b) {
            const pair = split(a, b, SPREADS, NOMINAL);
            if (!pair) return null;
            const spread = PROFILES[pair[0]];
            if (pair[1] !== spread.long && pair[1] !== spread.short) return null;
            return { spread: pair[0], leg: pair[1], isLong: pair[1] === spread.long };
        },
        summary: function (roles) {
            const spread = PROFILES[roles.spread];
            const longName = PROFILES[spread.long].tenor + '-year';
            const shortName = PROFILES[spread.short].tenor + '-year';
            return 'Partly mechanical: ' + spread.name + ' is the ' + longName + ' yield minus the ' + shortName
                + ' yield, so its change equals the change in the ' + longName + ' minus the change in the ' + shortName
                + '. Part of any relationship is arithmetic. Rates desks still study it, to see whether the curve has tended to steepen or flatten when yields rise, '
                + 'but read it as a description of how the curve moves, not as one series driving the other.';
        },
        mechanisms: function (roles) {
            const spread = PROFILES[roles.spread];
            const longName = PROFILES[spread.long].tenor + '-year';
            const shortName = PROFILES[spread.short].tenor + '-year';
            return [
                mech('identity', 'One is built from the other', spread.name + ' is the ' + longName + ' yield minus the ' + shortName + ' yield, so each week its change is the change in the '
                    + longName + ' minus the change in the ' + shortName + '. Part of the correlation is arithmetic, not economics.'),
                roles.isLong
                    ? mech('framework', 'What sets the sign', 'The correlation with the ' + longName + ' yield is positive whenever the ' + shortName + ' moves less than one-for-one with it: '
                        + 'for example “bear steepening”, when long yields rise faster than short ones, or “bull flattening”, when they fall faster. It turns negative only if the ' + shortName + ' moves more.')
                    : mech('framework', 'What sets the sign', 'The correlation with the ' + shortName + ' yield is negative whenever the ' + longName + ' moves less than one-for-one with it, as is typical when policy news drives the front end: '
                        + '“bull steepening” when front-end yields fall on expected cuts, “bear flattening” when they rise on expected hikes. It turns positive if the long end moves more.')
            ];
        },
        expected: function () { return expectSign(null, 'No fixed sign: it depends on which end of the curve has been moving more.'); },
        otherFactors: function (roles) { return ['the other leg of the spread', 'expectations for Fed policy', 'the term premium at the long end']; },
        desk: function (roles) {
            const spread = PROFILES[roles.spread];
            return {
                uses: ['Reading the curve. Whether ' + spread.name + ' steepens with rising or with falling yields tells a rates desk whether a move is coming from the policy-driven front end or from term premium and supply at the long end.'],
                questions: [
                    'Is the curve steepening because front-end yields are falling, or because long-end yields are rising?',
                    'Has that pattern changed as the Fed moved between hiking, holding and cutting?'
                ]
            };
        }
    },
    {
        id: 'inflation-split',
        mechanical: true,
        match: function (a, b) {
            const ids = ['us10y', 'us10yreal', 'us10ybe'];
            return inGroup(a, ids) && inGroup(b, ids) ? { ids: [a, b].sort() } : null;
        },
        summary: function () {
            return 'Partly mechanical: the 10-year breakeven is the 10-year nominal yield minus the 10-year TIPS (real) yield, so the three are tied by arithmetic. '
                + 'Desks use the split to ask whether a move in nominal yields came from real yields, often linked to growth and policy, or from inflation compensation.';
        },
        mechanisms: function (roles) {
            const list = [
                mech('identity', 'An exact split', 'The 10-year breakeven is the 10-year nominal yield minus the 10-year TIPS yield, so each week the change in the nominal yield equals the change in the real yield plus the change in breakeven.'),
                mech('framework', 'Two kinds of news', 'Real yields move mainly with expected real policy rates and growth; breakevens with inflation expectations and inflation risk. Desks use the split to see which kind of news moved nominal yields.')
            ];
            if (roles.ids.indexOf('us10y') < 0) {
                list.push(mech('tendency', 'No settled sign between the two parts', 'Real yields and breakevens can rise together on strong growth news, or move apart: an inflation scare can lift breakevens while expectations of a Fed response lift real yields too, '
                    + 'and in market stress TIPS can sell off more than ordinary Treasuries, raising real yields and lowering breakevens at once. That last effect is about liquidity, not inflation expectations.'));
            }
            return list;
        },
        expected: function (roles) {
            return roles.ids.indexOf('us10y') >= 0
                ? expectSign(1, 'Positive: the nominal yield contains the other series.')
                : expectSign(null, 'No fixed sign between the real yield and breakeven inflation.');
        },
        otherFactors: function () { return ['the TIPS liquidity premium', 'the inflation-risk premium', 'oil prices, through expected inflation']; },
        desk: function () {
            return {
                uses: ['Decomposing a move. Rates and inflation desks split each move in nominal yields into real yield and breakeven before deciding what it means.'],
                questions: ['Is this week’s move in the 10-year coming from real yields or from breakevens?', 'Are breakevens following oil, or views about the Fed and long-run inflation?']
            };
        }
    },
    {
        id: 'real-breakeven-curve',
        match: function (a, b) {
            const pair = split(a, b, ['us10yreal', 'us10ybe'], NOMINAL);
            return pair ? { measure: pair[0], nominal: pair[1] } : null;
        },
        summary: function (roles) {
            return roles.measure === 'us10yreal'
                ? 'Real yields and nominal Treasury yields share expectations of Fed policy and growth, so they tend to rise and fall together. The real yield here is a 10-year measure, so against another maturity part of any difference is the maturity gap.'
                : 'Breakeven inflation and nominal Treasury yields share inflation news: higher expected inflation raises nominal yields directly, and front-end yields through expected Fed responses. The breakeven here is a 10-year measure, so against another maturity part of any difference is the maturity gap.';
        },
        mechanisms: function (roles) {
            const tenor = PROFILES[roles.nominal].tenor;
            const list = roles.measure === 'us10yreal'
                ? [mech('framework', 'Shared policy and growth expectations', 'Real yields move with expected real policy rates and growth. When markets expect the Fed to tighten, front-end and real yields tend to rise together; nominal yields also contain inflation compensation, which real yields do not.')]
                : [mech('framework', 'Shared inflation news', 'Higher expected inflation raises inflation compensation in nominal yields, and can lift front-end yields further if markets expect the Fed to respond.'),
                    mech('tendency', 'But not always together', 'If markets expect the Fed to respond to inflation aggressively, front-end yields can rise while longer-run inflation compensation falls, so the sign is not settled.')];
            if (tenor !== 10) list.push(mech('identity', 'Different maturities', 'The ' + (roles.measure === 'us10yreal' ? 'real yield' : 'breakeven') + ' is a 10-year measure and the nominal yield a ' + tenor + '-year one, so part of any difference reflects the maturity gap rather than inflation or growth.'));
            return list;
        },
        expected: function (roles) {
            return roles.measure === 'us10yreal' ? expectSign(1, 'Usually positive.') : expectSign(null, 'Often positive, but not reliably.');
        },
        otherFactors: function () { return ['the term premium', 'the TIPS liquidity premium', 'the inflation-risk premium']; },
        desk: function (roles) {
            return {
                uses: ['Attribution. Desks ask whether moves in ' + PROFILES[roles.nominal].label + ' are coming from real rates or from inflation compensation, because the two have different implications for policy and for other assets.'],
                questions: ['Is the front end moving with real yields (policy and growth) or with breakevens (inflation)?', 'Does the link hold equally when inflation is high and when it is low?']
            };
        }
    },
    {
        id: 'curve-slope',
        match: function (a, b) {
            const pair = split(a, b, SPREADS, NOMINAL.concat(SPREADS, ['us10yreal', 'us10ybe']));
            return pair ? { spread: pair[0], other: pair[1] } : null;
        },
        summary: function (roles) {
            if (inGroup(roles.other, ['us10yreal', 'us10ybe'])) {
                return 'The slope of the Treasury curve against a component of long-term yields. Long-end moves in real yields or inflation compensation can steepen or flatten the curve, but there is no fixed relationship; treat any pattern as descriptive.';
            }
            return 'The slope of the Treasury curve against another rates series. Rates desks study how the curve’s slope moves with the level of yields '
                + 'and with other parts of the curve; both respond to the same news about policy, growth, inflation and the term premium.';
        },
        mechanisms: function (roles) {
            const list = [
                mech('framework', 'Slope and level share news', 'The slope of the curve and the level of yields both respond to news about policy, growth, inflation and the term premium, but not in fixed proportions.'),
                mech('tendency', 'Which end moves more', 'When markets price Fed cuts, front-end yields usually fall more than long-end yields, so lower yields come with a steeper curve. When long-end yields rise on supply or term-premium news, higher yields come with a steeper curve. Which effect dominates changes over time.')
            ];
            if (SPREADS.indexOf(roles.other) >= 0) list.push(mech('framework', 'Two slopes of one curve', 'Both spreads measure the slope of the same curve over overlapping maturities, so they share drivers without being tied by arithmetic.'));
            if (inGroup(roles.other, ['us10yreal', 'us10ybe'])) list.push(mech('possible', 'Long-end components', 'A rise in long-term real yields or inflation compensation lifts the long end more than the front end, which would steepen the curve; whether it does depends on what the front end does at the same time.'));
            return list;
        },
        expected: function () { return expectSign(null, 'No fixed sign: it changes with the policy cycle.'); },
        otherFactors: function () { return ['expectations for Fed policy', 'the term premium', 'Treasury supply']; },
        desk: function (roles) {
            return {
                uses: ['Directional curve views. A desk with a view on yields often expresses it through the curve; knowing whether the curve has been steepening or flattening as yields move tells it which trade matches the view.'],
                questions: ['Is the curve currently steepening with rising yields (bear steepening) or with falling yields (bull steepening)?', 'Did the relationship flip when the Fed moved from hiking to cutting?']
            };
        }
    },
    {
        id: 'dollar-rates',
        match: function (a, b) {
            const pair = split(a, b, DOLLAR, US_RATES);
            return pair ? { fx: pair[0], rate: pair[1] } : null;
        },
        summary: function () {
            return 'Rates and FX desks watch how the dollar responds to US yields, especially the 2-year, which tracks expected Federal Reserve policy: '
                + 'higher US yields relative to those abroad tend to make dollar assets more attractive. This model uses the US yield alone, not a rate differential, '
                + 'so it leaves out the other country’s yields and central bank, and also growth expectations, risk premia, capital flows, positioning, liquidity and central-bank communication.';
        },
        mechanisms: function (roles) {
            const fx = PROFILES[roles.fx];
            const list = [];
            if (fx.kind === 'fx') {
                list.push(mech('pricing', 'Forward prices and the rate gap', 'The forward exchange rate for ' + fx.pair + ' is spot adjusted for the gap between dollar and ' + fx.currency + ' interest rates (covered interest parity, apart from a small cross-currency basis). '
                    + 'This holds by arbitrage, but it ties the forward to the spot rate; it does not say which way spot should move.'));
            }
            list.push(mech('tendency', 'Relative returns', 'When US yields rise relative to those abroad, holding dollar assets pays more, which can draw capital into the dollar, and currencies with rising relative yields have often strengthened over short horizons. '
                + 'The textbook theory that a higher-yielding currency should instead fall by the rate gap (uncovered interest parity) fits the data poorly, which is why carry strategies have earned returns on average.'));
            const rate = roles.rate;
            if (rate === 'us2y') list.push(mech('framework', 'Why the 2-year', 'The 2-year is the clearest market read of expected Fed policy, so it is the Treasury yield FX desks most often set against the dollar.'));
            else if (rate === 'us5y') list.push(mech('framework', 'Why the 5-year', 'The 5-year mixes the expected policy path with longer-run rate expectations, so its link to the dollar is usually a little looser than the 2-year’s.'));
            else if (rate === 'us10yreal') list.push(mech('tendency', 'Real returns', 'Real yields measure the inflation-adjusted return on dollar assets, which matters to international investors comparing markets; higher US real yields have often coincided with a stronger dollar.'));
            else list.push(mech('possible', 'Why a long yield is looser', 'Long yields also carry the term premium. A rise driven by growth or policy expectations tends to support the dollar; one driven by fiscal or inflation worries need not, so the link is usually looser than at the front end.'));
            if (roles.fx === 'usdjpy') {
                list.push(mech('possible', 'The carry trade', 'With Japanese rates near zero for many years, investors have borrowed in yen to hold higher-yielding dollar assets. A wider US–Japan rate gap makes that more attractive and adds to yen selling; a sudden unwinding can drive sharp yen rallies.'));
                list.push(mech('possible', 'Japanese investors’ hedging', 'A Japanese investor who buys Treasuries and hedges the currency risk pays roughly the gap between US and Japanese short rates, through the forward. When that cost is high, more may hold dollar assets unhedged or stay at home; both change demand for yen, though the size of the effect is hard to measure.'));
                list.push(mech('tendency', 'The yen as a haven', 'The yen has often strengthened when global risk appetite falls sharply, which can coincide with falling US yields and add to a positive correlation.'));
                list.push(mech('tendency', 'Intervention', 'Japan’s Ministry of Finance has bought yen to slow its fall, for example in 2022 and 2024. Weeks with intervention, or the threat of it, can break the usual link.'));
            } else if (roles.fx === 'eurusd') {
                list.push(mech('tendency', 'Policy divergence', 'Much of EUR/USD’s movement reflects the gap between expected Fed and European Central Bank policy. A US yield on its own captures only the US half.'));
                list.push(mech('possible', 'Energy and growth', 'The euro area imports most of its energy, so energy shocks can weaken the euro whatever US yields do.'));
            } else if (roles.fx === 'gbpusd') {
                list.push(mech('tendency', 'Policy divergence', 'GBP/USD reflects the gap between expected Fed and Bank of England policy. A US yield on its own captures only the US half.'));
                list.push(mech('possible', 'Risk appetite and UK news', 'Sterling is often sensitive to global risk appetite and to UK fiscal and political news, which can outweigh the effect of rates.'));
            } else {
                list.push(mech('framework', 'An average of many currencies', 'As a trade-weighted average against 26 currencies, the index smooths out much country-specific news, so its link to US yields reflects the dollar’s common component.'));
            }
            return list;
        },
        expected: function (roles) {
            const fx = PROFILES[roles.fx];
            return fx.dollar > 0
                ? expectSign(1, 'Usually positive: higher US yields have tended to go with a stronger dollar, and ' + fx.label + ' rises when the dollar strengthens.')
                : expectSign(-1, 'Usually negative: higher US yields have tended to go with a stronger dollar, and ' + fx.label + ' falls when the dollar strengthens.');
        },
        otherFactors: function (roles) {
            const fx = PROFILES[roles.fx];
            const list = fx.kind === 'fx' ? [fx.bank + '’s policy and ' + fx.yields] : ['policy and yields in the other economies in the index'];
            list.push('relative growth expectations', 'risk appetite', 'investor positioning', 'capital flows', 'market liquidity', 'geopolitical events');
            if (roles.fx === 'usdjpy') list.push('the risk of intervention');
            return list;
        },
        limits: function (roles) {
            const fx = PROFILES[roles.fx];
            if (fx.kind !== 'fx') return ['The textbook driver is the gap between US yields and yields abroad. This page correlates the US side only.'];
            return ['The textbook driver is the differential: the US yield minus ' + fx.yields + '. Those yields are not available here from a free, licensed source, so the page correlates the US half of the differential only.'];
        },
        desk: function (roles) {
            const fx = PROFILES[roles.fx];
            const rate = PROFILES[roles.rate];
            const front = roles.rate === 'us2y' ? 'US front-end yields' : rate.label.replace(/^the /, '');
            return {
                uses: [
                    'Checking that the currency trades as expected. FX desks monitor whether ' + fx.label + ' is still responding to US rates, or whether something else has taken over.',
                    'Watching for a change of driver. A falling short-horizon correlation is often the first sign that another influence, such as risk sentiment' + (roles.fx === 'usdjpy' ? ', intervention' : '') + ' or the other central bank, is gaining weight.',
                    'Risk. The correlation affects how a combined rates and FX position behaves, and how well one hedges the other.'
                ],
                questions: [
                    'Is ' + fx.label + ' still responding to changes in ' + front + '?',
                    'Has the short-term relationship weakened relative to the 52-week relationship?',
                    fx.kind === 'fx'
                        ? 'Should ' + fx.yields + ', risk sentiment' + (roles.fx === 'usdjpy' ? ' or intervention risk' : ' or ' + fx.bank + '’s guidance') + ' be investigated as additional explanatory variables?'
                        : 'Is the dollar moving on US rates, or on global risk appetite?',
                    'Is the relationship different when yields are rising from when they are falling?'
                ]
            };
        }
    },
    {
        id: 'currency-index',
        mechanical: true,
        match: function (a, b) {
            const pair = split(a, b, CURRENCIES, ['usdbroad']);
            return pair ? { fx: pair[0] } : null;
        },
        summary: function () {
            return 'Partly mechanical: the broad dollar index is a trade-weighted average of the dollar against many currencies, including the euro, '
                + 'the pound and the yen, so it contains part of the other series by construction. A close fit is expected and says little about cause.';
        },
        mechanisms: function (roles) {
            const fx = PROFILES[roles.fx];
            return [
                mech('identity', 'Part of the index', 'The broad index is a trade-weighted average of the dollar against 26 currencies, including the ' + fx.currency + ', so part of the correlation is by construction.'),
                mech('tendency', 'The common dollar factor', 'Beyond that, many currencies move together against the dollar on US news, so the ' + fx.currency + ' shares the index’s common component.')
            ];
        },
        expected: function (roles) {
            const fx = PROFILES[roles.fx];
            return fx.dollar > 0
                ? expectSign(1, 'Positive: both rise when the dollar strengthens.')
                : expectSign(-1, 'Negative: the index rises when the dollar strengthens, ' + fx.label + ' falls.');
        },
        otherFactors: function (roles) { return [PROFILES[roles.fx].bank + '’s policy', 'news specific to the other currencies in the index']; },
        desk: function (roles) {
            const fx = PROFILES[roles.fx];
            return {
                uses: ['Separating dollar news from ' + fx.currency + ' news. When ' + fx.label + ' moves more than the broad dollar implies, the news is probably about the ' + fx.currency + '.'],
                questions: ['How much of this week’s move in ' + fx.label + ' was the dollar, and how much the ' + fx.currency + '?']
            };
        }
    },
    {
        id: 'currency-pair',
        match: function (a, b) {
            return inGroup(a, CURRENCIES) && inGroup(b, CURRENCIES) ? { ids: [a, b] } : null;
        },
        summary: function () {
            return 'Both are exchange rates against the US dollar, so they share the dollar leg: much of their co-movement can reflect broad dollar moves '
                + 'rather than anything specific to either currency. Check the quotations before reading the sign.';
        },
        mechanisms: function (roles) {
            const a = PROFILES[roles.ids[0]];
            const b = PROFILES[roles.ids[1]];
            const list = [mech('tendency', 'The shared dollar leg', 'Both are quoted against the dollar, so a broad dollar move shows up in both. '
                + (a.dollar === b.dollar
                    ? 'Both are quoted the same way round, so the same dollar move pushes them in the same direction.'
                    : 'They are quoted the opposite way round, so the same dollar move pushes them in opposite directions: check the quotation before reading the sign.'))];
            if (roles.ids.indexOf('usdjpy') < 0) list.push(mech('possible', 'European links', 'The euro and sterling are also tied by close trade and financial links between the UK and the euro area.'));
            else list.push(mech('tendency', 'The yen’s different behaviour', 'The yen has often strengthened in sharp falls in risk appetite, when other currencies weaken, which can loosen its link to the other currency.'));
            return list;
        },
        expected: function (roles) {
            const sign = PROFILES[roles.ids[0]].dollar * PROFILES[roles.ids[1]].dollar;
            return expectSign(sign, sign > 0 ? 'Positive: a broad dollar move pushes both the same way.' : 'Negative: a broad dollar move pushes them in opposite directions, because of how they are quoted.');
        },
        otherFactors: function (roles) { return roles.ids.map(function (id) { return PROFILES[id].bank + '’s policy'; }).concat(['risk appetite']); },
        desk: function (roles) {
            const a = PROFILES[roles.ids[0]];
            const b = PROFILES[roles.ids[1]];
            return {
                uses: ['Cross rates. Trading the ' + a.currency + ' against the ' + b.currency + ' directly (the cross) is in effect trading the difference between the two dollar rates; the more they move as one, the less the cross moves.'],
                questions: ['Is the dollar driving both, or is one currency moving on its own news?']
            };
        }
    },
    {
        id: 'oil-benchmarks',
        match: function (a, b) {
            return inGroup(a, OIL) && inGroup(b, OIL) ? {} : null;
        },
        summary: function () {
            return 'Two crude-oil benchmarks driven largely by the same global supply and demand; commodity desks trade the spread between them. '
                + 'A close relationship is expected from the common driver.';
        },
        mechanisms: function () {
            return [
                mech('framework', 'One global market', 'Both are benchmarks for light crude, so news about global supply and demand moves both.'),
                mech('tendency', 'Arbitrage, with frictions', 'Oil can be shipped between markets, which keeps the gap between WTI and Brent within a range set by transport costs, pipeline capacity and US export capacity. When those limits bind, the gap can widen sharply and the correlation fall.')
            ];
        },
        expected: function () { return expectSign(1, 'Strongly positive.'); },
        otherFactors: function () { return ['US inventories at Cushing', 'pipeline and export capacity', 'differences in when the two prices are assessed']; },
        desk: function () {
            return {
                uses: ['The Brent–WTI spread. Commodity desks trade the difference between the two; the correlation shows how much they move as one.'],
                questions: ['If the correlation has dropped, is the spread moving on US-specific factors such as inventories or export capacity?']
            };
        }
    },
    {
        id: 'oil-breakeven',
        match: function (a, b) {
            const pair = split(a, b, OIL, ['us10ybe']);
            return pair ? { oil: pair[0] } : null;
        },
        summary: function () {
            return 'Inflation desks watch how breakeven inflation moves with oil, because energy prices feed directly into headline inflation '
                + 'and can shift inflation expectations.';
        },
        mechanisms: function () {
            return [
                mech('framework', 'Oil feeds headline inflation', 'TIPS are indexed to headline US consumer prices (CPI-U), which include petrol and other energy. Higher oil prices raise expected headline inflation, and so the inflation compensation priced into breakevens.'),
                mech('tendency', 'Strongest at short maturities', 'An oil shock affects inflation over the next months more than over ten years, so a 10-year breakeven responds less than a short one, although it has often still moved with oil.')
            ];
        },
        expected: function () { return expectSign(1, 'Usually positive.'); },
        otherFactors: function () { return ['the inflation-risk premium', 'TIPS liquidity', 'confidence in the Fed’s inflation target']; },
        desk: function () {
            return {
                uses: ['Inflation trading. Inflation desks treat oil as one of the main drivers of breakevens when judging whether inflation compensation is cheap or expensive.'],
                questions: ['Are breakevens moving on oil, or on views about the Fed and long-run inflation?']
            };
        }
    },
    {
        id: 'oil-dollar',
        match: function (a, b) {
            const pair = split(a, b, OIL, DOLLAR);
            return pair ? { oil: pair[0], fx: pair[1] } : null;
        },
        summary: function (roles) {
            if (roles.fx === 'usdbroad') {
                return 'Oil is priced in dollars, and cross-asset desks watch how the dollar and commodity prices move together. '
                    + 'The relationship should not be assumed to be stable; compare the years in the table below.';
            }
            return 'Oil is priced in dollars, so oil and exchange rates against the dollar can move together through the dollar, and through the effect of energy prices on importers’ trade balances. '
                + 'Neither link is stable; compare the years in the table below.';
        },
        mechanisms: function (roles) {
            const list = [
                mech('framework', 'Priced in dollars', 'A weaker dollar makes oil cheaper in other currencies, which can support demand and the dollar price; a stronger dollar works the other way.'),
                mech('tendency', 'An unstable link', 'This is the usual reason given for oil rising when the dollar falls, but the link has been unstable. Global growth can lift both, and the US is now a large oil producer and exporter, so higher oil prices no longer weigh on its trade balance as they once did.')
            ];
            if (roles.fx === 'usdjpy') list.push(mech('possible', 'Japan imports its oil', 'Japan imports almost all of its oil, so higher prices worsen its trade balance, one channel through which oil can weaken the yen.'));
            if (roles.fx === 'eurusd') list.push(mech('possible', 'An energy importer', 'The euro area imports most of its energy, so energy price spikes can weigh on the euro.'));
            return list;
        },
        expected: function () { return expectSign(null, 'Often described as oil up, dollar down, but not stable.'); },
        otherFactors: function () { return ['global growth', 'risk appetite', 'OPEC+ supply decisions', 'US monetary policy']; },
        desk: function (roles) {
            return {
                uses: ['Cross-asset risk. Oil and the dollar both respond to global growth and risk sentiment, so a portfolio exposed to both may be less diversified than it looks.'],
                questions: ['Is the link being driven by global growth news (both moving together) or by the pricing channel (moving apart)?', 'Has the relationship changed sign between calendar years?']
            };
        }
    },
    {
        id: 'oil-rates',
        match: function (a, b) {
            const pair = split(a, b, OIL, US_RATES);
            return pair ? { oil: pair[0], rate: pair[1] } : null;
        },
        summary: function () {
            return 'Oil and Treasury yields are linked through inflation and growth: higher oil prices lift expected inflation, and strong global demand raises both. '
                + 'A supply shock can push them apart, so the sign is not stable. Breakeven inflation is usually the cleaner series to set against oil.';
        },
        mechanisms: function (roles) {
            const real = roles.rate === 'us10yreal';
            return [
                real
                    ? mech('framework', 'Inflation largely drops out', 'Real yields exclude inflation compensation, so the inflation channel that links oil to nominal yields largely drops out; what remains is mainly growth and policy.')
                    : mech('framework', 'The inflation channel', 'Higher oil prices lift expected inflation, and so the inflation compensation in nominal yields; at the front end they can also shift expectations for Fed policy.'),
                mech('tendency', 'Growth and supply pull in opposite directions', 'Strong global demand raises both oil prices and yields. A supply shock raises oil but can lower yields if it is expected to hurt growth. The two can push the correlation in opposite directions, so its sign is not stable.')
            ];
        },
        expected: function () { return expectSign(null, 'No stable sign: demand-driven and supply-driven oil moves push yields in different directions.'); },
        otherFactors: function () { return ['Fed policy', 'the term premium', 'global growth', 'OPEC+ supply decisions']; },
        desk: function () {
            return {
                uses: ['Inflation inputs. Rates desks watch oil as an input to inflation expectations; the breakeven is usually the cleaner series to compare with it.'],
                questions: ['Is the move in yields coming through breakevens (inflation) or real yields (growth and policy)?', 'Are recent oil moves demand-driven or supply-driven?']
            };
        }
    }
];

const GENERIC = Object.freeze({
    id: 'none',
    generic: true,
    summary: 'No standard desk rationale is offered here for this pair. The tool will still fit a line, but a relationship found '
        + 'without a prior reason to expect one deserves extra scepticism: with many pairs and periods to try, some will look significant by chance.'
});

// The relationship for a pair of indicator ids, whichever order they come in.
// Returns { id, mechanical, generic, summary, mechanisms, expected, otherFactors, limits, desk }.
export function relationshipFor(a, b) {
    for (let index = 0; index < FAMILIES.length; index += 1) {
        const family = FAMILIES[index];
        const roles = family.match(a, b);
        if (!roles) continue;
        return {
            id: family.id,
            mechanical: Boolean(family.mechanical),
            generic: false,
            summary: family.summary(roles),
            mechanisms: family.mechanisms(roles),
            expected: family.expected(roles),
            otherFactors: family.otherFactors(roles),
            limits: family.limits ? family.limits(roles) : [],
            desk: family.desk(roles)
        };
    }
    const pa = PROFILES[a];
    const pb = PROFILES[b];
    return {
        id: GENERIC.id,
        mechanical: false,
        generic: true,
        summary: GENERIC.summary,
        mechanisms: [mech('possible', 'No established direct link', 'There is no well-established economic mechanism linking '
            + (pa ? pa.label : a) + ' and ' + (pb ? pb.label : b) + ' directly that this page can explain reliably. '
            + 'Any co-movement may come from drivers they share, such as US monetary policy or global risk appetite, and with many possible pairs some will correlate by chance.')],
        expected: expectSign(null, 'No expectation.'),
        otherFactors: ['US monetary policy', 'global risk appetite'],
        limits: [],
        desk: {
            uses: ['Screening. Desks scan many correlations, but treat one without an economic reason behind it as a prompt for questions, not as a relationship to rely on.'],
            questions: ['Is a third variable driving both series?', 'Does the relationship survive in other periods and at other frequencies?']
        }
    };
}
