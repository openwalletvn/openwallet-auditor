// The facts Owalski checks, in plain words. Each kind knows how to read the number openwallet.vn shows and how to ask
// for it without giving it away. Only facts with one clear number are sampled.

export interface Shown { value: number; unit: 'VND' | '%' | 'days' }
export interface FieldKind {
    /** the fact's path on the card (also the field name in a finding) */
    path: (card: any) => string[];
    /** the number shown for that path, or undefined when it isn't one clear number */
    shown: (card: any, path: string) => Shown | undefined;
    /** the question, in plain words, without the value */
    ask: (card: any, path: string, unit: Shown['unit']) => string;
    /** how often it is sampled: fees, rates and cashback count most */
    weight: number;
}

const at = (o: any, p: string) => p.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);

/** A fee as shown: a currency amount or a rate (percent). "free", tiers and unknowns are not one clear number. */
function fee(card: any, path: string): Shown | undefined {
    const v = at(card, path);
    if (!v || typeof v.amount !== 'number') return undefined;
    if (v.type === 'currency') return {value: v.amount, unit: 'VND'};
    if (v.type === 'rate') return {value: v.amount, unit: '%'};
    return undefined;
}
const unitWords = (u: Shown['unit']) => u === 'VND' ? 'in VND' : u === '%' ? 'as a percent' : 'in days';

/**
 * The card as the questions name it. A business card says so: its pages and fee schedule sit in the bank's business
 * section (doanh nghiệp), where a search for the card's name alone often doesn't lead (MB Hi Biz, Sacombank business).
 */
export const cardWords = (c: any, kind = 'card') =>
    `the ${kind} "${c.name}" (${c.bank.name}${c.for_business ? ', a business card / thẻ doanh nghiệp' : ''})`;

/**
 * The period the bank states an interest rate in, from the card's public data: most Vietnamese banks quote per month
 * (%/tháng). Asking every rate "per year" made each monthly one "not found" (6 of 6 until 2026-12-12).
 */
export const ratePeriod = (c: any): 'month' | 'year' => (c.interest_rate?.period === 'month' ? 'month' : 'year');

function feeKind(key: string, words: string, weight: number): FieldKind {
    const path = `fees.${key}`;
    return {
        weight,
        path: c => (fee(c, path) ? [path] : []),
        shown: fee,
        ask: (c, _p, u) => `${words} of ${cardWords(c)}, ${unitWords(u)}`,
    };
}

export const KINDS: Record<string, FieldKind> = {
    'fees.annual': feeKind('annual', 'The annual fee (phí thường niên) of the main card (thẻ chính)', 3),
    'fees.foreign': feeKind('foreign', 'The total fee on a purchase in a foreign currency, every percentage fee added up (phí xử lý giao dịch ngoại tệ + phí chuyển đổi ngoại tệ / phí chênh lệch tỷ giá)', 2),
    'fees.cash_advance': feeKind('cash_advance', 'The cash advance / cash withdrawal fee (phí rút tiền mặt / ứng tiền mặt)', 1),
    'fees.late_payment': feeKind('late_payment', 'The late payment fee (phí chậm thanh toán)', 1),
    'fees.issuance': feeKind('issuance', 'The issuance fee (phí phát hành) of the main card', 1),
    'fees.annual_supplementary': feeKind('annual_supplementary', 'The annual fee of a supplementary card (thẻ phụ)', 1),
    interest_rate: {
        weight: 2,
        path: c => (typeof c.interest_rate?.max === 'number' && c.interest_rate.min === c.interest_rate.max ? ['interest_rate'] : []),
        shown: c => ({value: c.interest_rate.max, unit: '%'}),
        ask: c => ratePeriod(c) === 'month'
            ? `The monthly interest rate (lãi suất, %/tháng) on purchases of ${cardWords(c, 'credit card')}, as a percent per month (if the bank states it per year, divide by 12)`
            : `The yearly interest rate (lãi suất, %/năm) on purchases of ${cardWords(c, 'credit card')}, as a percent per year (if the bank states it per month, multiply by 12)`,
    },
    interest_free_days: {
        weight: 1,
        path: c => (typeof c.interest_free_days === 'number' ? ['interest_free_days'] : []),
        shown: c => ({value: c.interest_free_days, unit: 'days'}),
        ask: c => `The longest interest-free period (miễn lãi tối đa) of ${cardWords(c, 'credit card')}, in days`,
    },
    // Cashback: only a flat rate on all spending, at home or abroad, so the question can say which rate without
    // repeating OpenWallet's own description of the rule.
    'cashback.rules': {
        weight: 2,
        path: c => (c.cashback?.rules ?? []).flatMap((r: any, i: number) =>
            typeof r.rate === 'number' && (r.intents ?? []).length === 1 && r.intents[0] === 'all' && !r.merchants?.length
                && (!r.scope || Object.keys(r.scope).every(k => k === 'geography')) ? [`cashback.rules.${i}`] : []),
        shown: (c, p) => ({value: Math.round(at(c, p).rate * 100 * 1e6) / 1e6, unit: '%'}),
        ask: (c, p) => {
            const abroad = at(c, p).scope?.geography === 'foreign';
            return `The cashback rate (hoàn tiền) of ${cardWords(c)} on ${abroad ? 'spending abroad (nước ngoài)' : 'everyday spending, any category'}, as a percent`;
        },
    },
};

export function kindOf(path: string): FieldKind | undefined {
    return KINDS[path] ?? (path.startsWith('cashback.rules.') ? KINDS['cashback.rules'] : undefined);
}
