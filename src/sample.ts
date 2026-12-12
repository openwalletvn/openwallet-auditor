// O1: pick this week's cards at random and check every key number of each (cluster sampling: whole cards, so each
// sampled card gets a full result on its page). The seed is recorded: same seed + same public cards = same sample.
import {KINDS, kindOf} from './fields.js';

export interface Pick { card: string; field: string }

/** A small seeded random number generator (mulberry32). */
export function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** The seed of a run: the date (YYYY-MM-DD) as a number, written in the run log. */
export const seedOf = (date: string) => Number(date.replaceAll('-', ''));

/** The seed of the day's k-th run: the date for the first, then date × 100 + k (2026-12-04, run 2 → 2026120402). */
export const seedFor = (date: string, k: number) => (k > 1 ? seedOf(date) * 100 + k : seedOf(date));

/** Weighted pick of `n` (card, field) pairs from the cards given; at most one field per card. */
export function pick(cards: any[], n: number, seed: number): Pick[] {
    const pool: {card: string; field: string; w: number}[] = [];
    for (const c of cards) for (const k of Object.values(KINDS)) for (const field of k.path(c)) pool.push({card: c.id, field, w: k.weight});
    pool.sort((a, b) => (a.card + a.field).localeCompare(b.card + b.field)); // order independent of fetch order
    const r = rng(seed), out: Pick[] = [], used = new Set<string>();
    while (out.length < n && pool.length) {
        const total = pool.reduce((s, p) => s + p.w, 0);
        let x = r() * total, i = 0;
        while ((x -= pool[i].w) > 0) i++;
        const [p] = pool.splice(i, 1);
        if (used.has(p.card) || !kindOf(p.field)) continue;
        used.add(p.card);
        out.push({card: p.card, field: p.field});
    }
    return out;
}

/** Cluster sample: `n` cards at random among those with at least one key number, each with all its key numbers. */
export function pickCards(cards: any[], n: number, seed: number): {card: string; fields: string[]}[] {
    const eligible = cards.map(c => ({card: c.id, fields: Object.values(KINDS).flatMap(k => k.path(c))})).filter(x => x.fields.length)
        .sort((a, b) => a.card.localeCompare(b.card));
    const r = rng(seed);
    for (let i = eligible.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [eligible[i], eligible[j]] = [eligible[j], eligible[i]]; }
    return eligible.slice(0, n);
}

/** Owalski's two groups (stratified sampling): cards with cashback rules get more checks, the rest still get some. */
export type Stratum = 'cashback' | 'other';
export const stratumOf = (card: any): Stratum => ((card.cashback?.rules ?? []).length ? 'cashback' : 'other');

/** The key numbers of one card Owalski can check, or [] (a card with none is skipped). */
export const keyFields = (card: any): string[] => Object.values(KINDS).flatMap(k => k.path(card));
