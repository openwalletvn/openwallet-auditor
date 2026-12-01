// Owalski's weekly audit: O1 sample → O3 blind answers → O4 compare with what openwallet.vn shows (with planted errors).
//
//   npm run audit:week [-- --n 25] [--date YYYY-MM-DD]
//
// Writes runs/<date>-week.json: the seed, the model, every question, every page the answering step fetched, its answer
// and quote, what openwallet.vn showed, the verdict, and which checks were planted. Planted errors test Owalski itself:
// the shown value is swapped for a wrong one before comparing, and the answering step never knows which.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import {answer, MODEL} from './answer.js';
import {kindOf} from './fields.js';
import {bankSite, cardIds, getCard} from './public.js';
import {pick, rng, seedOf} from './sample.js';
import {acquireLock, releaseLock, runner} from './run.js';

export type Verdict = 'agree' | 'differ' | 'not-found';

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
    const n = args.includes('--n') ? Number(args[args.indexOf('--n') + 1]) : 25;
    const date = args.includes('--date') ? args[args.indexOf('--date') + 1] : new Date().toISOString().slice(0, 10);
    acquireLock('week');
    try {
        const seed = seedOf(date);
        const ids = await cardIds();
        // Cards are read through the public MCP; a candidate pool of 4n cards keeps the run quick.
        const r = rng(seed);
        const pool = [...ids].sort(() => r() - 0.5).slice(0, n * 4);
        const cards: any[] = [];
        for (const id of pool) { try { cards.push(await getCard(id)); } catch { /* not readable: skipped */ } }
        const picks = pick(cards, n, seed);
        const plantR = rng(seed ^ 0x5eed);
        // ~5 planted checks a month: one a week, and a second one week in four.
        const plantCount = Math.min(picks.length, 1 + (plantR() < 0.25 ? 1 : 0));
        const planted = new Set([...picks].sort(() => plantR() - 0.5).slice(0, plantCount).map(p => p.card));

        const client = new Anthropic();
        const checks = [];
        let cost = 0;
        for (const p of picks) {
            const card = cards.find(c => c.id === p.card)!;
            const kind = kindOf(p.field)!;
            const shownReal = kind.shown(card, p.field)!;
            const question = kind.ask(card, p.field, shownReal.unit);
            const site = await bankSite(card.bank.id);
            const a = await answer(client, question, site);
            cost += a.cost_usd;
            const isPlanted = planted.has(p.card);
            const shown = isPlanted ? plantedValue(shownReal.value, shownReal.unit, plantR) : shownReal.value;
            const verdict: Verdict = a.value == null ? 'not-found' : same(a.value, shown, shownReal.unit) ? 'agree' : 'differ';
            checks.push({card: p.card, card_url: card.url, bank: card.bank.id, field: p.field, unit: shownReal.unit, question, site,
                answer: {value: a.value, quote: a.quote, url: a.url, searches: a.searches, fetched: a.fetched, raw: a.raw, cost_usd: a.cost_usd},
                shown, ...(isPlanted && {planted: true, shown_real: shownReal.value}), verdict});
            console.log(`${verdict.padEnd(9)} ${isPlanted ? '[planted] ' : ''}${p.card} ${p.field}: shown ${shown} ${shownReal.unit}, bank ${a.value}`);
        }
        const log = {date, at: new Date().toISOString(), task: 'week', bot: 'owalski', runner: runner(), model: MODEL, seed, n,
            cost_usd: +cost.toFixed(4), checks};
        fs.mkdirSync('runs', {recursive: true});
        fs.writeFileSync(`runs/${date}-week.json`, JSON.stringify(log, null, 2) + '\n');
        console.log(`runs/${date}-week.json: ${checks.length} checks, $${cost.toFixed(4)}`);
    } finally {
        releaseLock();
    }
}

if (process.argv[1]?.endsWith('week.ts')) main().catch(e => { console.error(e); process.exit(1); });
