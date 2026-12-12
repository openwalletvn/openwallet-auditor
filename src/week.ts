// Owalski's weekly audit: O1 random cards, stratified (5 with cashback, 3 others) → O3 blind answers (all key numbers of a card in one call) → O4 compare with
// what openwallet.vn shows (with planted errors).
//
//   npm run audit:week [-- --cards 8] [--cashback 5] [--date YYYY-MM-DD]
//
// Writes runs/<date>-week.json: the seed, the model, every question, every page the answering step fetched, its answer
// and quote, what openwallet.vn showed, the verdict, and which checks were planted. Planted errors test Owalski itself:
// the shown value is swapped for a wrong one before comparing, and the answering step never knows which.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import {answerCard, MODEL} from './answer.js';
import {kindOf} from './fields.js';
import {bankSite, cardIds, getCard} from './public.js';
import {keyFields, rng, seedFor, stratumOf, type Stratum} from './sample.js';
import {acquireLock, releaseLock, runner} from './run.js';

export type Verdict = 'agree' | 'differ' | 'not-found';

/** The trace of the day's k-th run: runs/<date>-week.json, then -week-2.json, ... Earlier traces are never overwritten. */
export const runFile = (date: string, k: number) => `runs/${date}-week${k > 1 ? `-${k}` : ''}.json`;

/**
 * Which checks get a planted error: one a week, and a second one week in four (~5 a month), only among the numbers
 * Owalski found. A planted error on a number it couldn't find can't be caught, so counting it as a miss measured the
 * bank's pages, not Owalski (4 of the first 10 were). The answers are in before this runs, and the answering step
 * never sees what openwallet.vn shows, so it still can't know which checks are planted.
 */
export function choosePlanted(answered: {key: string; value: number | null}[], r: () => number): Set<string> {
    const candidates = answered.filter(a => a.value != null).map(a => a.key).sort();
    const count = Math.min(candidates.length, 1 + (r() < 0.25 ? 1 : 0));
    return new Set(candidates.sort(() => r() - 0.5).slice(0, count));
}

/** Equal within the unit's precision: VND and days exactly, percents to 0.001. */
export function same(a: number, b: number, unit: string): boolean {
    return unit === '%' ? Math.abs(a - b) < 0.001 : a === b;
}

/** A wrong value for a planted check: far enough off that a careful reader must notice. */
export function plantedValue(v: number, unit: string, r: () => number): number {
    const up = r() < 0.5;
    if (unit === '%') return Math.round((v + (up ? 0.5 : -0.5) * (v > 0.6 ? 1 : 0.2)) * 100) / 100 || v + 0.1;
    if (unit === 'days') return v + (up ? 10 : -5);
    return Math.round((v * (up ? 1.2 : 0.8)) / 1000) * 1000 || v + 50000;
}

async function main() {
    const args = process.argv.slice(2);
    const n = args.includes('--cards') ? Number(args[args.indexOf('--cards') + 1]) : 8;
    // Of those, how many from cards with cashback (owner: 10 of 15 on 2026-12-01; 8 cards a week from 2026-12-04, budget)
    const nCashback = args.includes('--cashback') ? Number(args[args.indexOf('--cashback') + 1]) : Math.round(n * 2 / 3);
    const date = args.includes('--date') ? args[args.indexOf('--date') + 1] : new Date().toISOString().slice(0, 10);
    acquireLock('week');
    try {
        // A second run on the same day (a manual re-run) gets its own file and its own seed, so it samples other cards
        // (until 2026-12-12 it reused the date's seed and checked the same cards again). The first run's seed is the date.
        let k = 1;
        while (fs.existsSync(runFile(date, k))) k++;
        const file = runFile(date, k);
        const seed = seedFor(date, k);
        const ids = await cardIds();
        // Stratified sample: read cards through the public MCP in a random order (seeded) and keep each one until its
        // group's quota is filled. How many of each group were read tells the scorecard how big each group is.
        const r = rng(seed);
        const order = [...ids].sort((a, b) => a.localeCompare(b));
        for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
        const quota: Record<Stratum, number> = {cashback: nCashback, other: n - nCashback};
        const scanned: Record<Stratum, number> = {cashback: 0, other: 0};
        const cards: any[] = [];
        const picks: {card: string; fields: string[]; stratum: Stratum}[] = [];
        for (const id of order) {
            if (picks.filter(p => p.stratum === 'cashback').length >= quota.cashback && picks.filter(p => p.stratum === 'other').length >= quota.other) break;
            let card: any;
            try { card = await getCard(id); } catch { continue; }
            const stratum = stratumOf(card);
            scanned[stratum]++;
            const fields = keyFields(card);
            if (!fields.length || picks.filter(p => p.stratum === stratum).length >= quota[stratum]) continue;
            cards.push(card);
            picks.push({card: id, fields, stratum});
        }
        const client = new Anthropic();
        const answered: any[] = [];
        let cost = 0;
        for (const p of picks) {
            const card = cards.find(c => c.id === p.card)!;
            const qs = p.fields.map(field => {
                const kind = kindOf(field)!;
                const shown = kind.shown(card, field)!;
                return {field, shown, question: kind.ask(card, field, shown.unit)};
            });
            const site = await bankSite(card.bank.id);
            const a = await answerCard(client, qs.map(q => ({field: q.field, question: q.question})), site);
            cost += a.cost_usd;
            qs.forEach((q, i) => answered.push({p, card, q, site, ans: a.answers.find(x => x.field === q.field)!,
                // The card's one call (pages read, searches, cost, raw answer, why it stopped) is kept once, on its first check.
                ...(i === 0 && {call: {searches: a.searches, fetched: a.fetched, cost_usd: a.cost_usd, raw: a.raw, stops: a.stops, ...(a.images && {images: a.images})}})}));
            console.log(`  ${p.card}: ${qs.length} numbers, $${a.cost_usd}${a.images ? `, read ${a.images.length} image(s)` : ''}`);
        }
        const plantR = rng(seed ^ 0x5eed);
        const planted = choosePlanted(answered.map(x => ({key: `${x.p.card}|${x.q.field}`, value: x.ans.value})), plantR);
        const checks = answered.map(({p, card, q, ans, site, call}) => {
            const isPlanted = planted.has(`${p.card}|${q.field}`);
            const shown = isPlanted ? plantedValue(q.shown.value, q.shown.unit, plantR) : q.shown.value;
            const verdict: Verdict = ans.value == null ? 'not-found' : same(ans.value, shown, q.shown.unit) ? 'agree' : 'differ';
            console.log(`${verdict.padEnd(9)} ${isPlanted ? '[planted] ' : ''}${p.card} ${q.field}: shown ${shown} ${q.shown.unit}, bank ${ans.value}`);
            return {card: p.card, card_url: card.url, bank: card.bank.id, stratum: p.stratum, field: q.field, unit: q.shown.unit, question: q.question, site,
                answer: {value: ans.value, quote: ans.quote, url: ans.url}, ...(call && {call}),
                shown, ...(isPlanted && {planted: true, shown_real: q.shown.value}), verdict};
        });
        const log = {date, at: new Date().toISOString(), task: 'week', bot: 'owalski', runner: runner(), model: MODEL, seed,
            sampling: 'stratified-cards', cards: picks.length, strata: {cashback: {quota: quota.cashback, scanned: scanned.cashback}, other: {quota: quota.other, scanned: scanned.other}},
            cost_usd: +cost.toFixed(4), checks};
        fs.mkdirSync('runs', {recursive: true});
        fs.writeFileSync(file, JSON.stringify(log, null, 2) + '\n');
        console.log(`${file}: ${picks.length} cards, ${checks.length} checks, $${cost.toFixed(4)}`);
    } finally {
        releaseLock();
    }
}

if (process.argv[1]?.endsWith('week.ts')) main().catch(e => { console.error(e); process.exit(1); });
