// O6: file each confirmed error as a public issue in this repo (label "de-xuat-sua"), with the finding as one ```json
// block anyone can read, including OpenWallet's Owie. Planted checks are never filed. Optionally pings a Discord channel.
//
//   npm run audit:report [-- runs/<date>-week.json]
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import {latestRun} from './tiebreak.js';

export const LABEL = 'de-xuat-sua';

export function issueBody(c: any, runFile: string): string {
    const finding = {owalski: 1, card: c.card, field: c.field, shown: c.shown, bank_value: c.tiebreak?.value ?? c.answer.value,
        unit: c.unit, quote: c.tiebreak?.quote ?? c.answer.quote, source_url: c.tiebreak?.url ?? c.answer.url, trace: `${runFile}#${c.card}`};
    return [
        `Owalski đã đối chiếu **${c.field}** của thẻ ${c.card_url} với trang của ngân hàng.`,
        '',
        `- OpenWallet đang hiển thị: **${c.shown} ${c.unit}**`,
        `- Ngân hàng ghi: **${finding.bank_value} ${c.unit}**`,
        `- Trích dẫn: "${finding.quote}"`,
        `- Nguồn: ${finding.source_url}`,
        '',
        'Không có trích dẫn thì không tính: đề xuất này kèm trích dẫn nguyên văn và đã qua bước phân xử độc lập.',
        '',
        '```json',
        JSON.stringify(finding, null, 2),
        '```',
    ].join('\n');
}

function main() {
    const file = process.argv[2] ?? latestRun();
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));
    const discord = process.env.OWALSKI_DISCORD_WEBHOOK;
    for (const c of run.checks) {
        // A filed finding that a later tiebreak sides against (openwallet.vn was right): close it, saying why.
        if (c.reported && !c.reported.closed && c.tiebreak?.winner === 'openwallet') {
            const n = c.reported.url.split('/').pop();
            const note = `Owalski đã phân xử lại theo tiêu chí kiểm toán mới (biểu phí được ưu tiên hơn trang giới thiệu thẻ; phí áp dụng cho khách hàng thông thường). `
                + `Kết quả: số trên OpenWallet đúng ("${c.tiebreak.quote ?? ''}"). Đề xuất này là báo động nhầm và được tính vào thẻ điểm của Owalski, không phải lỗi dữ liệu của OpenWallet.`;
            execFileSync('gh', ['issue', 'close', n, '--comment', note], {encoding: 'utf8'});
            c.reported.closed = {at: new Date().toISOString(), reason: 'false alarm'};
            console.log(`closed ${c.reported.url} (false alarm)`);
            continue;
        }
        if (c.planted || c.reported || c.tiebreak?.winner !== 'bank') continue;
        const title = `[Đề xuất sửa] ${c.card}: ${c.field}`;
        const url = execFileSync('gh', ['issue', 'create', '--title', title, '--label', LABEL, '--body', issueBody(c, file)], {encoding: 'utf8'}).trim();
        c.reported = {url, at: new Date().toISOString()};
        console.log(`filed ${url}`);
        if (discord) {
            fetch(discord, {method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({content: `Owalski: ${title} ${url}`, allowed_mentions: {parse: []}})})
                .then(r => { if (!r.ok) console.log(`::warning::Discord webhook refused the message (${r.status})`); })
                .catch(e => console.log(`::warning::Discord webhook failed: ${e.message}`));
        }
    }
    fs.writeFileSync(file, JSON.stringify(run, null, 2) + '\n');
}

if (process.argv[1]?.endsWith('report.ts')) main();
