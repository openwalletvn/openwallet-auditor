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

/** A number as the model wrote it: 800.000 → 800000, 2,27 → 2.27; anything else → null. */
export const num = (v: any): number | null => {
    const n = typeof v === 'number' ? v : v == null ? null : Number(String(v).replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    return n != null && Number.isFinite(n) ? n : null;
};

/** The first {...} in a reply, parsed, or null. */
export function parseJson(text: string): any {
    try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { return null; }
}

const IMAGE = /\.(png|jpe?g|webp|gif)(\?|#|$)/i;
const MEDIA: Record<string, string> = {png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif'};

/** Same bank: the image's host ends with the bank site's host (without www.). */
export function onBankSite(url: string, site: string | undefined): boolean {
    if (!site) return false;
    try {
        const host = (u: string) => new URL(u).hostname.replace(/^www\./, '');
        return host(url) === host(site) || host(url).endsWith('.' + host(site));
    } catch { return false; }
}

/**
 * The image files among the pages the answering step fetched, on the bank's own site, once each. web_fetch can't read
 * an image, so a fee schedule published as a PNG (MSB's is) came back "not found" for every fee on it.
 */
export function imageUrls(fetched: string[], site: string | undefined): string[] {
    const seen = new Set<string>(), out: string[] = [];
    for (const u of fetched) {
        if (!IMAGE.test(u) || !onBankSite(u, site)) continue;
        let key = u;
        try { key = decodeURI(u).normalize('NFC'); } catch { /* keep as is */ }
        if (!seen.has(key)) { seen.add(key); out.push(u); }
    }
    return out;
}

/** Download an image; Vietnamese file names are tried as written, composed (NFC) and decomposed (NFD). */
export async function download(url: string): Promise<{data: string; media_type: string} | null> {
    let decoded = url;
    try { decoded = decodeURI(url); } catch { /* keep */ }
    const tries = [...new Set([url, encodeURI(decoded.normalize('NFC')), encodeURI(decoded.normalize('NFD'))])];
    for (const u of tries) {
        try {
            const res = await fetch(u, {signal: AbortSignal.timeout(30_000), headers: {'User-Agent': 'Mozilla/5.0 (Owalski auditor)'}});
            const type = res.headers.get('content-type') ?? '';
            if (!res.ok || !type.startsWith('image/')) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length > 5_000_000) return null; // the API's limit per image
            const ext = (u.match(IMAGE)?.[1] ?? '').toLowerCase();
            return {data: buf.toString('base64'), media_type: MEDIA[ext] ?? type.split(';')[0]};
        } catch { /* next */ }
    }
    return null;
}

/** One answering call: the agent loop, then one plain "reply now" turn when it ended without the JSON. */
async function run(client: Anthropic, messages: Anthropic.MessageParam[], tools: any[]) {
    let cost = 0, searches = 0, text = '';
    const fetched: string[] = [], stops: string[] = [];
    const call = async () => {
        const r: any = await client.messages.create({model: MODEL, max_tokens: 6000, system: SYSTEM, ...(tools.length && {tools}), messages} as any);
        cost += (r.usage.input_tokens * PRICE.in + r.usage.output_tokens * PRICE.out) / 1e6;
        const s = r.usage.server_tool_use?.web_search_requests ?? 0;
        searches += s; cost += s * PRICE.search;
        stops.push(r.stop_reason);
        let t = '';
        for (const b of r.content) {
            if (b.type === 'server_tool_use' && b.name === 'web_fetch' && b.input?.url) fetched.push(b.input.url);
            if (b.type === 'text') t += b.text;
        }
        text += t;
        return r;
    };
    let r: any;
    for (let turn = 0; turn < 6; turn++) {
        r = await call();
        if (r.stop_reason !== 'pause_turn') break;
        messages.push({role: 'assistant', content: r.content});
    }
    // MB on 2026-12-04: the loop ended with no text at all, so every number of the card was "not found".
    if (!parseJson(text)?.answers && r) {
        if (r.stop_reason !== 'pause_turn') messages.push({role: 'assistant', content: r.content});
        messages.push({role: 'user', content: 'Reply now with the JSON only, from what you have read so far; null where the documents you read do not state the value.'});
        text = '';
        await call();
    }
    return {text, fetched, searches, cost, stops};
}

/**
 * One card, all its sampled numbers, in one call: the bank's pages are found and read once. Same blindness: the
 * questions carry no OpenWallet value, quote or source, and openwallet.vn is blocked. Numbers still missing after that
 * get a second look at any image documents it fetched from the bank's site (downloaded and shown to the model).
 */
export async function answerCard(client: Anthropic, questions: {field: string; question: string}[], site: string | undefined)
    : Promise<{answers: FieldAnswer[]; searches: number; fetched: string[]; cost_usd: number; raw: string; stops: string[]; images?: string[]}> {
    const list = (qs: typeof questions) => qs.map((q, i) => `${i + 1}. [${q.field}] ${q.question}`).join('\n');
    const shape = 'Reply with JSON only: {"answers": [{"field": "<the [tag] of the question>", "value": <number or null>, "quote": "<exact text>", "url": "<document>"}]}, one per question.';
    // Every card used all 3 searches until 2026-12-12, and 18 of 44 "not found" were documents it didn't reach in time
    // (Lotte's fee schedule PDF, MB Hi Biz's): 5 searches and 8 fetches, with turns to match in run().
    const tools: any[] = [
        {type: 'web_search_20250305', name: 'web_search', max_uses: 5, blocked_domains: BLOCKED},
        {type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 8, blocked_domains: BLOCKED},
    ];
    const first = await run(client, [{role: 'user', content:
        `Check these facts about one card on the bank's own documents:\n${list(questions)}\n\nThe bank's website: ${site ?? '(unknown)'}\n\n${shape}`}], tools);
    let cost = first.cost;
    const stops = [...first.stops];
    const parsed = parseJson(first.text) ?? {};
    const answers: FieldAnswer[] = questions.map(q => {
        const a = (parsed.answers ?? []).find((x: any) => x.field === q.field) ?? {};
        return {field: q.field, value: num(a.value), quote: a.quote ?? null, url: a.url ?? null};
    });
    let raw = first.text;

    const missing = questions.filter(q => answers.find(a => a.field === q.field)!.value == null);
    const urls = missing.length ? imageUrls(first.fetched, site).slice(0, 3) : [];
    const images: string[] = [];
    const blocks: any[] = [];
    for (const u of urls) {
        const img = await download(u);
        if (!img) continue;
        images.push(u);
        blocks.push({type: 'text', text: `Document ${images.length}: ${u}`}, {type: 'image', source: {type: 'base64', ...img}});
    }
    if (blocks.length) {
        const second = await run(client, [{role: 'user', content: [...blocks, {type: 'text', text:
            `These images are the bank's own documents. Read these facts about the card from them:\n${list(missing)}\n\n`
            + `${shape} The quote is the text as printed in the image; the url is the document's url above.`}]}], []);
        cost += second.cost;
        stops.push(...second.stops.map(s => `images:${s}`));
        raw += '\n--- images ---\n' + second.text;
        for (const a of parseJson(second.text)?.answers ?? []) {
            const target = answers.find(x => x.field === a.field && x.value == null);
            const value = num(a.value);
            if (target && value != null) Object.assign(target, {value, quote: a.quote ?? null, url: a.url ?? images[0]});
        }
    }
    return {answers, searches: first.searches, fetched: first.fetched, cost_usd: +cost.toFixed(5), raw: raw.slice(0, 4000), stops,
        ...(images.length && {images})};
}
