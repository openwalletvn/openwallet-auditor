import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KINDS} from './fields.js';
import {pick, pickCards, rng, seedFor, seedOf, stratumOf} from './sample.js';
import {cardChecks, wilson, scorecard} from './scorecard.js';
import {choosePlanted, plantedValue, runFile, same} from './week.js';
import {imageUrls, onBankSite} from './answer.js';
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

test('planted errors go only where Owalski found a value; a planted check with no answer is not a miss', () => {
    const answered = [{key: 'a|fees.annual', value: 1}, {key: 'a|fees.foreign', value: null}, {key: 'b|fees.annual', value: null}];
    for (let s = 0; s < 50; s++) assert.deepEqual([...choosePlanted(answered, rng(s))], ['a|fees.annual']);
    assert.equal(choosePlanted([{key: 'x', value: null}], rng(1)).size, 0);
    const run = {date: '2026-12-04', checks: [
        {card: 'd', bank: 'b', field: 'fees.annual', verdict: 'differ', planted: true, shown: 9, shown_real: 5, answer: {value: 5}},
        {card: 'e', bank: 'b', field: 'fees.late_payment', verdict: 'not-found', planted: true, shown: 4.5, shown_real: 5, answer: {value: null}},
    ]};
    const s = scorecard([run]);
    assert.deepEqual([s.auditor.planted, s.auditor.planted_caught, s.auditor.catch_rate, s.auditor.planted_unanswered], [1, 1, 1, 1]);
});

test('a re-run the same day gets its own seed and file; the first run keeps the date', () => {
    assert.equal(seedFor('2026-12-04', 1), seedOf('2026-12-04'));
    assert.equal(seedFor('2026-12-04', 2), 2026120402);
    assert.notEqual(seedFor('2026-12-04', 2), seedFor('2026-12-04', 3));
    assert.deepEqual([runFile('2026-12-04', 1), runFile('2026-12-04', 2)], ['runs/2026-12-04-week.json', 'runs/2026-12-04-week-2.json']);
});

test('image documents: only on the bank\'s own site, once each however the name is encoded', () => {
    const site = 'https://www.msb.com.vn/';
    const fetched = ['https://www.msb.com.vn/khach-hang-ca-nhan/the/msb-visa-m-wave/',
        'https://www.msb.com.vn/msb-website/MSB_Biểu-phí-thẻ-2026-1-scaled.png',
        'https://www.msb.com.vn/msb-website/MSB_Bi%E1%BB%83u-ph%C3%AD-th%E1%BA%BB-2026-1-scaled.png',
        'https://cdn.example.com/fees.png'];
    assert.deepEqual(imageUrls(fetched, site), ['https://www.msb.com.vn/msb-website/MSB_Biểu-phí-thẻ-2026-1-scaled.png']);
    assert.ok(onBankSite('https://static.msb.com.vn/a.png', site));
    assert.ok(!onBankSite('https://msb.com.vn.evil.io/a.png', site));
    assert.deepEqual(imageUrls(fetched, undefined), []);
});

test('interest rates are asked in the period the card states them; business cards say so', () => {
    const monthly = {...card('m'), interest_rate: {min: 3.99, max: 3.99, period: 'month'}};
    const yearly = {...card('y'), interest_rate: {min: 33, max: 33, period: 'year'}};
    assert.match(KINDS.interest_rate.ask(monthly, 'interest_rate', '%'), /per month/);
    assert.match(KINDS.interest_rate.ask(yearly, 'interest_rate', '%'), /per year \(if/);
    assert.match(KINDS.interest_rate.ask(card('x'), 'interest_rate', '%'), /per year \(if/); // no period: yearly, as before
    assert.ok(!KINDS.interest_rate.ask(monthly, 'interest_rate', '%').includes('3.99'));
    assert.match(KINDS['fees.annual'].ask({...card('b'), for_business: true}, 'fees.annual', 'VND'), /thẻ doanh nghiệp/);
    assert.ok(!KINDS['fees.annual'].ask(card('p'), 'fees.annual', 'VND').includes('doanh nghiệp'));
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

test('weekly Discord message: a quiet week says so, filed findings are listed', async () => {
    const {weeklyMessage} = await import('./weekly-message.js');
    const c = (card: string, verdict: string, extra = {}) => ({card, field: 'fees.annual', verdict, ...extra});
    const quiet = weeklyMessage({date: '2026-12-16', checks: [c('a', 'agree'), c('a', 'not-found'), c('b', 'differ', {planted: true})]}, {data: {accuracy: 0.981, checked: 160}});
    assert.match(quiet, /2 numbers checked/);
    assert.match(quiet, /Planted errors caught: 1 of 1/);
    assert.match(quiet, /No finding filed/);
    assert.match(quiet, /98\.1%/);
    const filed = weeklyMessage({date: '2026-12-16', checks: [c('x', 'differ', {reported: {url: 'https://github.com/o/r/issues/9'}})]}, null);
    assert.match(filed, /Findings filed \(1\)/);
    assert.match(filed, /issues\/9/);
});
