// O5: settle each "differ" of the latest weekly run. A fresh Claude Sonnet call gets two answers as "A" and "B"
// (which one is openwallet.vn's is decided by a coin flip and not told), the pages behind them, and reads them itself.
// Planted checks are settled without a call: their "shown" value is known to be wrong.
//
//   npm run audit:tiebreak [-- runs/<date>-week.json]
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import {mcp} from './public.js';
import {rng} from './sample.js';
import {acquireLock, releaseLock} from './run.js';

const MODEL = 'claude-sonnet-5-5';
const PRICE = {in: 2, out: 10};

export function latestRun(): string {
    // <date>-week.json, then <date>-week-2.json, -3 ... for re-runs the same day: order by date, then run number.
    const key = (f: string) => { const m = f.match(/^(\d{4}-\d{2}-\d{2})-week(?:-(\d+))?\.json$/); return m ? `${m[1]}-${(m[2] ?? '1').padStart(3, '0')}` : ''; };
    const runs = fs.readdirSync('runs').filter(f => key(f)).sort((a, b) => key(a).localeCompare(key(b)));
    if (!runs.length) throw new Error('no weekly run yet');
    return `runs/${runs.at(-1)}`;
}

async function main() {
    const file = process.argv[2] ?? latestRun();
    acquireLock('tiebreak');
    try {
        const run = JSON.parse(fs.readFileSync(file, 'utf8'));
        const client = new Anthropic();
        const coin = rng(run.seed ^ 0x71e);
        let cost = 0;
        for (const c of run.checks) {
            if (c.verdict !== 'differ' || c.tiebreak) continue;
            if (c.planted) { c.tiebreak = {winner: 'bank', planted: true}; continue; }
            // OpenWallet's side, with its quote and source: the tie-breaker may read both pages.
            const card = await mcp('get_card', {card_id: c.card, include_quotes: true});
            const ev = card.evidence?.[c.field];
            const ours = {value: c.shown, quote: ev?.quote ?? null, url: card.sources?.find((s: any) => s.id === ev?.source)?.url ?? null};
            const theirs = {value: c.answer.value, quote: c.answer.quote, url: c.answer.url};
            const oursIsA = coin() < 0.5;
            const [A, B] = oursIsA ? [ours, theirs] : [theirs, ours];
            const r: any = await client.messages.create({
                model: MODEL, max_tokens: 4000,
                system: 'You settle a disagreement about one fact of a Vietnamese bank card. Read the bank\'s own current pages '
                    + '(fetch the URLs given, or search the bank\'s site). Reply with JSON only: {"correct": "A" | "B" | "neither", '
                    + '"value": <number the bank states now, or null>, "quote": "<exact text>", "url": "<page>"}.',
                tools: [{type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, blocked_domains: ['openwallet.vn']},
                    {type: 'web_search_20250305', name: 'web_search', max_uses: 2, blocked_domains: ['openwallet.vn']}] as any,
                messages: [{role: 'user', content: `${c.question}\n\nAnswer A: ${JSON.stringify(A)}\nAnswer B: ${JSON.stringify(B)}\nThe bank's website: ${c.site}`}],
            } as any);
            cost += (r.usage.input_tokens * PRICE.in + r.usage.output_tokens * PRICE.out) / 1e6 + (r.usage.server_tool_use?.web_search_requests ?? 0) * 0.01;
            const text = r.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
            let t: any = {};
            try { t = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* undecided */ }
            const winner = t.correct === 'A' ? (oursIsA ? 'openwallet' : 'bank') : t.correct === 'B' ? (oursIsA ? 'bank' : 'openwallet') : 'undecided';
            // "bank" means Owalski's answer (what the bank states) was right and openwallet.vn shows something else.
            c.tiebreak = {winner, value: t.value ?? null, quote: t.quote ?? null, url: t.url ?? null, ours_was: oursIsA ? 'A' : 'B', model: MODEL};
            console.log(`${c.card} ${c.field}: ${winner}`);
        }
        run.tiebreak_cost_usd = +((run.tiebreak_cost_usd ?? 0) + cost).toFixed(4);
        fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n');
    } finally {
        releaseLock();
    }
}

if (process.argv[1]?.endsWith('tiebreak.ts')) main().catch(e => { console.error(e); process.exit(1); });
