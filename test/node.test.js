'use strict';
// Runs against a real database, through a real ODBC driver:
//   EPSQL_TEST_CONNECTION  connection string, without user and password
//   EPSQL_TEST_USER, EPSQL_TEST_PASSWORD  optional
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');

const connectionString = process.env.EPSQL_TEST_CONNECTION;
const options = { skip: connectionString ? false : 'EPSQL_TEST_CONNECTION is not set' };
const sqlServer = { skip: /SQL Server/.test(connectionString) ? false : 'Only for SQL Server' };

let helper, nodes;
if (connectionString) {
    helper = require('node-red-node-test-helper');
    nodes = [require('../epsql.js'), require('@node-red/nodes/core/common/25-catch.js')];
    helper.init(require.resolve('node-red'));

    beforeEach(() => new Promise((resolve) => helper.startServer(resolve)));
    afterEach(async () => {
        await helper.unload();
        await new Promise((resolve) => helper.stopServer(resolve));
    });
}

const credentials = { cn: { username: process.env.EPSQL_TEST_USER, password: process.env.EPSQL_TEST_PASSWORD } };

async function load(query, connection) {
    const flow = [
        { id: 'f', type: 'tab' },
        Object.assign({ id: 'cn', type: 'epsql-CN', mode: 'string', connectionString }, connection),
        Object.assign({ id: 'q', z: 'f', type: 'epsql', epsqlCN: 'cn', query: '', outField: 'payload', template: false, wires: [['out']] }, query),
        { id: 'c', z: 'f', type: 'catch', scope: null, uncaught: false, wires: [['errors']] },
        { id: 'out', z: 'f', type: 'helper' },
        { id: 'errors', z: 'f', type: 'helper' }
    ];
    await new Promise((resolve) => helper.load(nodes, flow, credentials, resolve));
}

function run(msg) {
    return new Promise((resolve) => {
        const out = helper.getNode('out'), errors = helper.getNode('errors');
        const finish = (result) => {
            out.removeAllListeners('input');
            errors.removeAllListeners('input');
            resolve(result);
        };
        out.on('input', (m) => finish({ msg: m }));
        errors.on('input', (m) => finish({ error: m.error, msg: m }));
        helper.getNode('q').receive(msg);
    });
}

async function sql(text, params) {
    const result = await run({ payload: text, params });
    assert.ifError(result.error && new Error(result.error.message));
    return result.msg;
}

async function createTable() {
    await run({ payload: 'DROP TABLE epsql_test' });
    await sql('CREATE TABLE epsql_test (id INTEGER, name VARCHAR(50), big BIGINT)');
}

test('inserts and reads rows with parameters', options, async () => {
    await load();
    await createTable();
    const name = "O'Brien; DROP TABLE epsql_test --";
    const inserted = await sql('INSERT INTO epsql_test (id, name) VALUES (?, ?)', [1, name]);
    assert.strictEqual(inserted.rowCount, 1);
    const { payload } = await sql('SELECT id, name FROM epsql_test WHERE name = ?', [name]);
    assert.deepStrictEqual(payload, [{ id: 1, name }]);
});

test('results can be converted to JSON', options, async () => {
    await load();
    await createTable();
    await sql('INSERT INTO epsql_test (id, big) VALUES (1, 5000000000)');
    const { payload } = await sql('SELECT big, name FROM epsql_test');
    assert.strictEqual(Number(JSON.parse(JSON.stringify(payload))[0].big), 5000000000);
    assert.strictEqual(payload[0].name, null);
});

test('a flow from 0.0.x still uses templates, and Result to works', options, async () => {
    await load({ query: "SELECT '{{{payload}}}' AS v", template: undefined, outField: 'db.rows' });
    const { msg } = await run({ payload: 'hello' });
    assert.deepStrictEqual(msg.db.rows, [{ v: 'hello' }]);
    assert.strictEqual(msg.payload, 'hello');
});

test('templates are off unless chosen', options, async () => {
    await load({ query: "SELECT '{{{payload}}}' AS v" });
    const { msg } = await run({ payload: 'x' });
    assert.deepStrictEqual(msg.payload, [{ v: '{{{payload}}}' }]);
});

test('Catch gets the driver error, and the next query works', options, async () => {
    await load();
    const { error } = await run({ payload: 'SELECT * FROM table_that_does_not_exist' });
    assert.match(error.message, /table_that_does_not_exist/);
    assert.strictEqual(error.source.id, 'q');
    assert.strictEqual(Number((await sql('SELECT 1 AS one')).payload[0].one), 1);
});

test('Catch gets an error for an empty query, wrong params or a missing DSN', options, async () => {
    await load();
    assert.match((await run({ payload: 5 })).error.message, /no query/);
    assert.match((await run({ payload: 'SELECT 1', params: 'x' })).error.message, /must be an array/);
    assert.match((await run({ payload: 'SELECT 1', params: [new Date()] })).error.message, /Convert it to text/);
    await helper.unload();
    await load({}, { mode: 'dsn', driver: 'missing_dsn', connectionString: undefined });
    assert.ok((await run({ payload: 'SELECT 1' })).error);
});

test('SQL Server: bits are booleans and binary values are buffers', sqlServer, async () => {
    await load();
    const { payload } = await sql('SELECT CAST(0 AS BIT) AS b0, CAST(1 AS BIT) AS b1, CAST(NULL AS BIT) AS empty, 0xDEADBEEF AS bin');
    assert.deepStrictEqual(payload, [{ b0: false, b1: true, empty: null, bin: Buffer.from('deadbeef', 'hex') }]);
});

test('many messages at the same time all get an answer', options, async () => {
    await load();
    const answers = [];
    helper.getNode('out').on('input', (m) => answers.push(Number(m.payload[0].v)));
    for (let i = 0; i < 50; i++) helper.getNode('q').receive({ payload: 'SELECT ' + i + ' AS v' });
    const end = Date.now() + 10000;
    while (answers.length < 50 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepStrictEqual(answers.sort((a, b) => a - b), Array.from({ length: 50 }, (_, i) => i));
});

test('the password is never logged', options, async () => {
    const password = 'S3cret;}value';
    const output = [];
    const original = { out: process.stdout.write, err: process.stderr.write };
    credentials.cn.password = password;
    // Pass everything on: the test runner reports its results through stdout
    process.stdout.write = function (chunk) {
        output.push(String(chunk));
        return original.out.apply(process.stdout, arguments);
    };
    process.stderr.write = function (chunk) {
        output.push(String(chunk));
        return original.err.apply(process.stderr, arguments);
    };
    let result;
    try {
        await load();
        result = await run({ payload: 'SELECT * FROM table_that_does_not_exist' });
    } finally {
        process.stdout.write = original.out;
        process.stderr.write = original.err;
        credentials.cn.password = process.env.EPSQL_TEST_PASSWORD;
    }
    const logged = output.join('') + JSON.stringify(helper.log().args.map((a) => a[0])) + result.error.message;
    assert.ok(!logged.includes('S3cret'));
});
