// What Owalski reads from OpenWallet: only what anyone can. The sitemap of openwallet.vn and the public MCP
// (mcp.openwallet.vn). Nothing in OpenWallet's own repos is read, and nothing there exists for Owalski.

export const SITE = 'https://openwallet.vn';
export const MCP = 'https://mcp.openwallet.vn/mcp';

/** Card ids from the public sitemap (/the/<id>). */
export async function cardIds(): Promise<string[]> {
    const xml = await (await fetch(`${SITE}/sitemap.xml`)).text();
    return [...xml.matchAll(/<loc>https:\/\/openwallet\.vn\/the\/([a-z0-9-]+)<\/loc>/g)].map(m => m[1]).sort();
}

/** One call to a public MCP tool (stateless JSON-RPC over HTTP), parsed from its JSON text. */
export async function mcp<T = any>(name: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(MCP, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', Accept: 'application/json, text/event-stream'},
        body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'tools/call', params: {name, arguments: args}}),
    });
    const raw = await res.text();
    const json = raw.trimStart().startsWith('{') ? raw : raw.split('\n').filter(l => l.startsWith('data: ')).map(l => l.slice(6)).join('');
    const msg = JSON.parse(json);
    if (msg.error) throw new Error(`MCP ${name}: ${msg.error.message ?? JSON.stringify(msg.error)}`);
    const text = msg.result?.content?.find((c: any) => c.type === 'text')?.text;
    if (msg.result?.isError) throw new Error(`MCP ${name}: ${text}`);
    return JSON.parse(text);
}

/** The card as the public MCP shows it, without OpenWallet's quotes (the answering step must never see them). */
export const getCard = (id: string) => mcp('get_card', {card_id: id, include_quotes: false});

/** The bank's own site, from the public bank list. */
export async function bankSite(bankId: string): Promise<string | undefined> {
    const r = await mcp<{banks: {id: string; site?: string}[]}>('find_banks', {q: bankId});
    return r.banks.find(b => b.id === bankId)?.site;
}
