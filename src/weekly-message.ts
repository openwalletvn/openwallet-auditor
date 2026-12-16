// One Discord message after every weekly audit, findings or not, so a quiet week reads as "audited, nothing wrong"
// and silence always means the audit did not run. Prints the webhook's JSON body.
//
//   npm run -s audit:message [-- runs/<date>-week.json]
import fs from 'node:fs';
import {latestRun} from './tiebreak.js';

export function weeklyMessage(run: any, score: any): string {
    const checks: any[] = run.checks ?? [];
    const real = checks.filter(c => !c.planted);
    const planted = checks.filter(c => c.planted);
    const count = (v: string) => real.filter(c => c.verdict === v).length;
    const filed = real.filter(c => c.reported && !c.reported.closed);
    const caught = planted.filter(c => c.verdict === 'differ').length;
    const lines = [
        `**Owalski's weekly audit ${run.date}**: ${new Set(checks.map(c => c.card)).size} cards, ${real.length} numbers checked against the banks' own pages.`,
        `Agree ${count('agree')}, differ ${count('differ')}, not on the bank's page ${count('not-found')}. Planted errors caught: ${caught} of ${planted.length}.`,
        filed.length ? `Findings filed (${filed.length}):` : 'No finding filed: every difference was settled in openwallet.vn\'s favour or left undecided.',
        ...filed.slice(0, 8).map(c => `- ${c.card} ${c.field}: ${c.reported.url}`),
    ];
    if (score?.data) lines.push(`Published accuracy: ${(score.data.accuracy * 100).toFixed(1)}% (n=${score.data.checked}).`);
    return lines.join('\n').slice(0, 1900);
}

if (process.argv[1]?.endsWith('weekly-message.ts')) {
    const run = JSON.parse(fs.readFileSync(process.argv[2] ?? latestRun(), 'utf8'));
    const score = fs.existsSync('results/scorecard.json') ? JSON.parse(fs.readFileSync('results/scorecard.json', 'utf8')) : null;
    process.stdout.write(JSON.stringify({content: weeklyMessage(run, score), allowed_mentions: {parse: []}}));
}
