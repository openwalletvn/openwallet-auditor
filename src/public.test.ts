import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {internalHeader} from './public.js';

test('internal tag from env, else the local key file, else none', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'ow-')), 'internal.env');
    writeFileSync(f, 'export OW_INTERNAL_KEY="fromfile"\n');
    assert.deepEqual(internalHeader({OW_INTERNAL_KEY: 'env'}, f), {'X-OW-Internal': 'env'});
    assert.deepEqual(internalHeader({}, f), {'X-OW-Internal': 'fromfile'});
    assert.deepEqual(internalHeader({}, '/nonexistent'), {});
});
