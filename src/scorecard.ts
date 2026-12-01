// O7: the two public scorecards, from every run in runs/.
//   1. Owalski itself: does it meet the standard? Planted-error catch rate, false alarms, not-found rate, coverage, cost.
//   2. OpenWallet's data: accuracy of what openwallet.vn shows, with its margin (Wilson 95%), per field kind and month.
//
//   npm run audit:scorecard     → results/scorecard.json and results/SCORECARD.md
import fs from 'node:fs';

/** Wilson score interval (95%) for k successes out of n. */
export function wilson(k: number, n: number): {low: number; high: number} {
    if (!n) return {low: 0, high: 1};
    const z = 1.96, p = k / n, d = 1 + z * z / n;
    const c = (p + z * z / (2 * n)) / d, m = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
    return {low: Math.max(0, c - m), high: Math.min(1, c + m)};
}

const kindOf = (field: string) => field.startsWith('cashback.rules.') ? 'cashback' : field;

export function scorecard(runs: any[]) {
    const checks = runs.flatMap(r => r.checks.map((c: any) => ({...c, month: r.date.slice(0, 7)})));
    const real = checks.filter(c => !c.planted);
    const planted = checks.filter(c => c.planted);
    // Data accuracy: a real check counts when Owalski found the value; a "differ" counts against OpenWallet only when
    // the tiebreak says the bank's value is right.
    const judged = real.filter(c => c.verdict === 'agree' || (c.verdict === 'differ' && ['bank', 'openwallet'].includes(c.tiebreak?.winner)));
    const wrong = judged.filter(c => c.verdict === 'differ' && c.tiebreak.winner === 'bank');
    const ok = judged.length - wrong.length;
    const byKind: Record<string, {checked: number; correct: number}> = {};
    for (const c of judged) {
        const k = (byKind[kindOf(c.field)] ??= {checked: 0, correct: 0});
        k.checked++; if (!(c.verdict === 'differ' && c.tiebreak.winner === 'bank')) k.correct++;
    }
    const byMonth: Record<string, {checked: number; correct: number}> = {};
    for (const c of judged) {
        const m = (byMonth[c.month] ??= {checked: 0, correct: 0});
        m.checked++; if (!(c.verdict === 'differ' && c.tiebreak.winner === 'bank')) m.correct++;
    }
    // Owalski: a planted error is caught when it says "differ" and its own answer matches the real shown value.
    const caught = planted.filter(c => c.verdict === 'differ' && c.answer.value != null && Math.abs(c.answer.value - c.shown_real) < 0.001);
    const falseAlarms = real.filter(c => c.verdict === 'differ' && c.tiebreak?.winner === 'openwallet');
    const ci = wilson(ok, judged.length);
    return {
        updated: new Date().toISOString(),
        data: {
            accuracy: judged.length ? ok / judged.length : null, checked: judged.length, wrong: wrong.length, margin_95: ci,
            by_kind: byKind, by_month: byMonth,
        },
        auditor: {
            planted: planted.length, planted_caught: caught.length, catch_rate: planted.length ? caught.length / planted.length : null,
            false_alarms: falseAlarms.length, real_checks: real.length,
            not_found: real.filter(c => c.verdict === 'not-found').length,
            not_found_rate: real.length ? real.filter(c => c.verdict === 'not-found').length / real.length : null,
            undecided: real.filter(c => c.verdict === 'differ' && (!c.tiebreak || c.tiebreak.winner === 'undecided')).length,
            cards_covered: new Set(real.map(c => c.card)).size, banks_covered: new Set(real.map(c => c.bank)).size,
            cost_usd: +runs.reduce((s, r) => s + (r.cost_usd ?? 0) + (r.tiebreak_cost_usd ?? 0), 0).toFixed(4),
            runs: runs.length,
        },
    };
}

/**
 * Every real check per card, latest first, for anyone to show next to the card (openwallet.vn's card pages do):
 * results/checks.json. Planted checks are left out: their "shown" value was made up on purpose.
 */
export function cardChecks(runs: {file: string; run: any}[]) {
    const out: any[] = [];
    for (const {file, run} of runs) for (const c of run.checks ?? []) {
        if (c.planted) continue;
        const result = c.verdict === 'agree' ? 'match' : c.verdict === 'not-found' ? 'not-found'
            : c.tiebreak?.winner === 'bank' ? 'mismatch' : c.tiebreak?.winner === 'openwallet' ? 'match' : 'pending';
        out.push({card: c.card, field: c.field, date: run.date, result, unit: c.unit, shown: c.shown,
            bank_value: c.tiebreak?.value ?? c.answer?.value ?? null, source_url: c.tiebreak?.url ?? c.answer?.url ?? null,
            ...(c.reported?.url && {finding: c.reported.url}),
            trace: `https://github.com/openwalletvn/openwallet-auditor/blob/main/${file}`});
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.card.localeCompare(b.card));
}

function pct(x: number | null) { return x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`; }

function main() {
    const files = fs.existsSync('runs') ? fs.readdirSync('runs').filter(f => f.endsWith('.json')).sort() : [];
    const loaded = files.map(f => ({file: `runs/${f}`, run: JSON.parse(fs.readFileSync(`runs/${f}`, 'utf8'))}));
    const runs = loaded.map(l => l.run);
    const s = scorecard(runs);
    fs.mkdirSync('results', {recursive: true});
    fs.writeFileSync('results/scorecard.json', JSON.stringify(s, null, 2) + '\n');
    fs.writeFileSync('results/checks.json', JSON.stringify(cardChecks(loaded), null, 2) + '\n');
    const md = [
        '# Owalski scorecard',
        '',
        `Updated ${s.updated.slice(0, 10)} from ${s.auditor.runs} run(s).`,
        '',
        '## OpenWallet\'s data',
        '',
        `Accuracy of what openwallet.vn shows: **${pct(s.data.accuracy)}** (n=${s.data.checked}, 95% margin ${pct(s.data.margin_95.low)}–${pct(s.data.margin_95.high)}), ${s.data.wrong} wrong.`,
        '',
        '| Fact | Checked | Correct |', '|---|---|---|',
        ...Object.entries(s.data.by_kind).map(([k, v]) => `| ${k} | ${v.checked} | ${v.correct} |`),
        '',
        '## Owalski itself',
        '',
        `- Planted errors caught: **${s.auditor.planted_caught} of ${s.auditor.planted}** (${pct(s.auditor.catch_rate)})`,
        `- False alarms (tiebreak sided with openwallet.vn): ${s.auditor.false_alarms}`,
        `- Not found on the bank's own pages: ${s.auditor.not_found} of ${s.auditor.real_checks} (${pct(s.auditor.not_found_rate)})`,
        `- Undecided: ${s.auditor.undecided}`,
        `- Coverage: ${s.auditor.cards_covered} cards, ${s.auditor.banks_covered} banks`,
        `- Cost: $${s.auditor.cost_usd}`,
    ].join('\n') + '\n';
    fs.writeFileSync('results/SCORECARD.md', md);
    console.log(md);
}

if (process.argv[1]?.endsWith('scorecard.ts')) main();
