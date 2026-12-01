// O3: the blind answer. A fresh Claude call that gets only the question and the bank's site, searches and reads the
// bank's own pages itself, and answers with the number, the exact quote and the page. It never gets OpenWallet's value,
// quote or source, and openwallet.vn is blocked for its search and fetch tools.
import Anthropic from '@anthropic-ai/sdk';
import {CRITERIA} from './criteria.js';

export const MODEL = 'claude-haiku-5-5';
const PRICE = {in: 0.10, out: 0.50, search: 0.01}; // $ per 1M tokens; $ per web search
const BLOCKED = ['openwallet.vn'];

export interface Answer { value: number | null; quote: string | null; url: string | null; searches: number; fetched: string[]; cost_usd: number; raw: string }

const SYSTEM = [
    'You are Owalski, an auditor checking facts about a Vietnamese bank card on the bank\'s own website.',
    'Find the bank\'s current page or PDF that states it (card page, fee schedule "biểu phí", terms). Use only the bank\'s own documents.',
    'Answer in the JSON shape the user asks for; for one fact: {"value": <number or null>, "quote": "<exact text copied from the document that states it>", "url": "<the document>"}.',
    'value is null when the bank\'s documents do not state it. Never guess, never round, never use comparison sites or news.',
    'Write amounts as plain numbers: 800.000 VND is 800000; 2,27% is 2.27.',
    CRITERIA,
].join(' ');

export async function answer(client: Anthropic, question: string, site: string | undefined): Promise<Answer> {
    const messages: Anthropic.MessageParam[] = [{role: 'user', content: `${question}\n\nThe bank's website: ${site ?? '(unknown)'}`}];
    const tools: any[] = [
        {type: 'web_search_20250305', name: 'web_search', max_uses: 3, blocked_domains: BLOCKED},
        {type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 4, blocked_domains: BLOCKED},
    ];
    let cost = 0, searches = 0, text = '';
    const fetched: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
        const r: any = await client.messages.create({model: MODEL, max_tokens: 4000, system: SYSTEM, tools, messages} as any);
        cost += (r.usage.input_tokens * PRICE.in + r.usage.output_tokens * PRICE.out) / 1e6;
        const s = r.usage.server_tool_use?.web_search_requests ?? 0;
        searches += s; cost += s * PRICE.search;
        for (const b of r.content) {
            if (b.type === 'server_tool_use' && b.name === 'web_fetch' && b.input?.url) fetched.push(b.input.url);
            if (b.type === 'text') text += b.text;
        }
        if (r.stop_reason !== 'pause_turn') break;
        messages.push({role: 'assistant', content: r.content});
    }
    let ans: any = {};
    try { ans = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* value stays null */ }
    const value = typeof ans.value === 'number' ? ans.value : ans.value == null ? null : Number(String(ans.value).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    return {value: Number.isFinite(value) ? value : null, quote: ans.quote ?? null, url: ans.url ?? null, searches, fetched, cost_usd: +cost.toFixed(5), raw: text.slice(0, 2000)};
}

export interface FieldAnswer { field: string; value: number | null; quote: string | null; url: string | null }

/**
 * One card, all its sampled numbers, in one call: the bank's pages are found and read once. Same blindness: the
 * questions carry no OpenWallet value, quote or source, and openwallet.vn is blocked.
 */
export async function answerCard(client: Anthropic, questions: {field: string; question: string}[], site: string | undefined)
    : Promise<{answers: FieldAnswer[]; searches: number; fetched: string[]; cost_usd: number; raw: string}> {
    const list = questions.map((q, i) => `${i + 1}. [${q.field}] ${q.question}`).join('\n');
    const messages: Anthropic.MessageParam[] = [{role: 'user', content:
        `Check these facts about one card on the bank's own documents:\n${list}\n\nThe bank's website: ${site ?? '(unknown)'}\n\n`
        + 'Reply with JSON only: {"answers": [{"field": "<the [tag] of the question>", "value": <number or null>, "quote": "<exact text>", "url": "<document>"}]}, one per question.'}];
    const tools: any[] = [
        {type: 'web_search_20250305', name: 'web_search', max_uses: 3, blocked_domains: BLOCKED},
        {type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 5, blocked_domains: BLOCKED},
    ];
    let cost = 0, searches = 0, text = '';
    const fetched: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
        const r: any = await client.messages.create({model: MODEL, max_tokens: 6000, system: SYSTEM, tools, messages} as any);
        cost += (r.usage.input_tokens * PRICE.in + r.usage.output_tokens * PRICE.out) / 1e6;
        const s = r.usage.server_tool_use?.web_search_requests ?? 0;
        searches += s; cost += s * PRICE.search;
        for (const b of r.content) {
            if (b.type === 'server_tool_use' && b.name === 'web_fetch' && b.input?.url) fetched.push(b.input.url);
            if (b.type === 'text') text += b.text;
        }
        if (r.stop_reason !== 'pause_turn') break;
        messages.push({role: 'assistant', content: r.content});
    }
    let parsed: any = {};
    try { parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { /* all null */ }
    const num = (v: any) => {
        const n = typeof v === 'number' ? v : v == null ? null : Number(String(v).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
        return n != null && Number.isFinite(n) ? n : null;
    };
    const answers = questions.map(q => {
        const a = (parsed.answers ?? []).find((x: any) => x.field === q.field) ?? {};
        return {field: q.field, value: num(a.value), quote: a.quote ?? null, url: a.url ?? null};
    });
    return {answers, searches, fetched, cost_usd: +cost.toFixed(5), raw: text.slice(0, 4000)};
}
