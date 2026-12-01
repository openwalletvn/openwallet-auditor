import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KINDS} from './fields.js';
import {pick, pickCards, rng, seedOf, stratumOf} from './sample.js';
import {cardChecks, wilson, scorecard} from './scorecard.js';
import {plantedValue, same} from './week.js';
import {issueBody} from './report.js';

const card = (id: string) => ({id, name: id, bank: {id: 'b', name: 'B'}, fees: {annual: {amount: 800000, type: 'currency'}, foreign: {amount: 2.27, type: 'rate'}},
    interest_rate: {min: 19.5, max: 19.5}, cashback: {rules: [{rate: 0.005, intents: ['all']}, {rate: 0.02, intents: ['dining']}]}});

test('the sample is reproducible from its seed and takes one field per card', () => {
    const cards = Array.from({length: 40}, (_, i) => card(`c${i}`));
    const a = pick(cards, 10, seedOf('2026-12-02')), b = pick([...cards].reverse(), 10, seedOf('2026-12-02'));
    assert.deepEqual(a, b);
    assert.equal(new Set(a.map(p => p.card)).size, 10);
});

test('questions never contain the value', () => {
    const c = card('x');
    for (const k of Object.values(KINDS)) for (const p of k.path(c)) {
        const s = k.shown(c, p)!;
        assert.ok(!k.ask(c, p, s.unit).includes(String(s.value)), p);
    }
    assert.deepEqual(KINDS['cashback.rules'].path(c), ['cashback.rules.0']); // a category rule is not one clear question
});

test('planted values are wrong and comparisons respect units', () => {
    const r = rng(1);
    for (const [v, u] of [[800000, 'VND'], [2.27, '%'], [45, 'days'], [0.5, '%']] as const) assert.ok(!same(plantedValue(v, u, r), v, u));
    assert.ok(same(2.27, 2.2700001, '%'));
    assert.ok(!same(800000, 800001, 'VND'));
});

test('scorecard: accuracy with its margin, planted catches, false alarms', () => {
    const run = {date: '2026-12-02', cost_usd: 0.1, checks: [
        {card: 'a', bank: 'b', field: 'fees.annual', verdict: 'agree', answer: {value: 1}},
        {card: 'b', bank: 'b', field: 'fees.annual', verdict: 'differ', tiebreak: {winner: 'bank'}, answer: {value: 2}},
        {card: 'c', bank: 'b', field: 'fees.annual', verdict: 'differ', tiebreak: {winner: 'openwallet'}, answer: {value: 3}},
        {card: 'd', bank: 'b', field: 'fees.annual', verdict: 'differ', planted: true, shown: 9, shown_real: 5, answer: {value: 5}},
        {card: 'e', bank: 'b', field: 'fees.annual', verdict: 'not-found', answer: {value: null}},
    ]};
    const s = scorecard([run]);
    assert.equal(s.data.checked, 3);
    assert.equal(s.data.wrong, 1);
    assert.equal(s.auditor.planted_caught, 1);
    assert.equal(s.auditor.false_alarms, 1);
    assert.equal(s.auditor.not_found, 1);
    const w = wilson(98, 100);
    assert.ok(w.low > 0.92 && w.high < 1);
});

test('a finding carries the json block Owie reads', () => {
    const body = issueBody({card: 'x', card_url: 'u', field: 'fees.annual', unit: 'VND', shown: 800000, answer: {value: 900000, quote: 'q', url: 'https://bank'}, tiebreak: {winner: 'bank', value: 900000, quote: 'Thẻ chính: 900.000', url: 'https://bank/p'}}, 'runs/r.json');
    const json = JSON.parse(body.split('```json')[1].split('```')[0]);
    assert.deepEqual([json.owalski, json.card, json.field, json.quote], [1, 'x', 'fees.annual', 'Thẻ chính: 900.000']);
});

test('card checks leave planted ones out and say the result plainly', () => {
    const run = {date: '2026-12-02', checks: [
        {card: 'a', field: 'fees.annual', verdict: 'agree', shown: 1, unit: 'VND', answer: {value: 1, url: 'u'}},
        {card: 'b', field: 'fees.annual', verdict: 'differ', planted: true, shown: 9, shown_real: 5, answer: {value: 5}},
        {card: 'c', field: 'fees.foreign', verdict: 'differ', tiebreak: {winner: 'bank', value: 2.2, url: 'v'}, reported: {url: 'i'}, shown: 0, unit: '%', answer: {value: 2.2}},
    ]};
    const out = cardChecks([{file: 'runs/2026-12-02-week.json', run}]);
    assert.deepEqual(out.map(c => [c.card, c.result]), [['a', 'match'], ['c', 'mismatch']]);
    assert.equal(out[1].finding, 'i');
});

test('whole-card sample: reproducible, every key number of each card', () => {
    const cards = Array.from({length: 30}, (_, i) => card(`c${i}`));
    const a = pickCards(cards, 5, seedOf('2026-12-02')), b = pickCards([...cards].reverse(), 5, seedOf('2026-12-02'));
    assert.deepEqual(a, b);
    assert.equal(a.length, 5);
    assert.deepEqual([...a[0].fields].sort(), ['cashback.rules.0', 'fees.annual', 'fees.foreign', 'interest_rate']);
});

test('groups: cards with cashback rules, and the rest; weighted overall by group size', () => {
    assert.equal(stratumOf(card('x')), 'cashback');
    assert.equal(stratumOf({...card('y'), cashback: null}), 'other');
    const run = {date: '2026-12-08', strata: {cashback: {quota: 1, scanned: 1}, other: {quota: 1, scanned: 3}}, checks: [
        {card: 'a', bank: 'b', stratum: 'cashback', field: 'fees.annual', verdict: 'differ', tiebreak: {winner: 'bank'}, answer: {value: 2}},
        {card: 'b', bank: 'b', stratum: 'other', field: 'fees.annual', verdict: 'agree', answer: {value: 1}},
    ]};
    const s = scorecard([run]);
    assert.equal(s.data.strata.cashback.accuracy, 0);
    assert.equal(s.data.strata.other.accuracy, 1);
    assert.equal(s.data.weighted_accuracy, 0.75); // other cards are 3 of 4
});
