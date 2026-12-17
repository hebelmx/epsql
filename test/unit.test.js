'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const build = require('../lib/connection-string');
const Pool = require('../lib/pool');

test('builds the same DSN string as flows from 0.0.x', () => {
    assert.strictEqual(build({ driver: 'PLANT', database: 'prod', server: 'unused' }, { username: 'sa', password: 'secret' }),
        'DSN=PLANT;DATABASE=prod;UID=sa;PWD=secret');
});

test('quotes special characters, so a password cannot add options', () => {
    assert.strictEqual(build({ driver: 'PLANT' }, { username: 'sa', password: 'a;b}c' }), 'DSN=PLANT;UID=sa;PWD={a;b}}c}');
});

test('adds the credentials to a connection string', () => {
    assert.strictEqual(build({ mode: 'string', connectionString: 'Driver={X};Server=y;' }, { username: 'u' }), 'Driver={X};Server=y;UID=u');
    assert.throws(() => build({ mode: 'string' }, {}), /empty/);
    assert.throws(() => build({}, {}), /empty/);
});

function fakeDatabase() {
    const db = { opened: 0, closed: 0, fail: false };
    db.open = async () => {
        if (db.fail) throw new Error('down');
        db.opened++;
        return { close: async () => { db.closed++; } };
    };
    return db;
}

test('pool uses connections again and respects the maximum', async () => {
    const db = fakeDatabase();
    const pool = new Pool(db.open, 1);
    const first = await pool.acquire();
    const second = pool.acquire();
    pool.release(first);
    assert.strictEqual(await second, first);
    assert.strictEqual(db.opened, 1);
    pool.release(first);
    await pool.close();
    assert.strictEqual(db.closed, 1);
});

test('pool recovers after many failed connections', async () => {
    const db = fakeDatabase();
    const pool = new Pool(db.open, 2);
    db.fail = true;
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => pool.acquire()));
    assert.ok(results.every((r) => r.status === 'rejected'));
    db.fail = false;
    pool.release(await pool.acquire());
    await pool.close();
    assert.strictEqual(db.opened, db.closed);
});

test('pool closes idle connections and those released after close', async () => {
    const db = fakeDatabase();
    const pool = new Pool(db.open, 2, 20);
    pool.release(await pool.acquire());
    // The idle timer does not keep the process alive
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(db.closed, 1);
    const busy = await pool.acquire();
    await pool.close();
    pool.release(busy);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(db.closed, 2);
    await assert.rejects(pool.acquire(), /closed/);
});
