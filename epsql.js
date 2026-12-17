module.exports = function (RED) {
    'use strict';

    const mustache = require('mustache');
    const odbc = require('odbc');
    const buildConnectionString = require('./lib/connection-string');
    const Pool = require('./lib/pool');

    const DEFAULT_CONNECTIONS = 4;
    const LOGIN_TIMEOUT = 15; // seconds

    // odbc puts the useful text in odbcErrors
    function toError(err) {
        const details = (err.odbcErrors || []).filter((e) => e.message);
        if (!details.length) return err;
        const error = new Error(details.map((e) => e.message.trim()).join(' | '));
        error.code = details[0].state;
        return error;
    }

    // Other nodes and JSON cannot handle BigInt
    function fromBigInt(value) {
        if (typeof value !== 'bigint') return value;
        const number = Number(value);
        return Number.isSafeInteger(number) ? number : value.toString();
    }

    function toRows(result) {
        return Array.from(result, (row) => {
            const copy = {};
            Object.keys(row).forEach((key) => { copy[key] = fromBigInt(row[key]); });
            return copy;
        });
    }

    // ---------- Connection ----------

    function EpsqlConnection(config) {
        RED.nodes.createNode(this, config);

        const node = this;
        const credentials = node.credentials || {};
        const max = Math.max(1, parseInt(config.connections, 10) || DEFAULT_CONNECTIONS);
        const pool = new Pool(async function () {
            return odbc.connect({
                connectionString: buildConnectionString(config, credentials),
                loginTimeout: LOGIN_TIMEOUT
            });
        }, max);

        node.query = async function (sql, params) {
            let connection;
            try {
                connection = await pool.acquire();
                const result = params ? await connection.query(sql, params) : await connection.query(sql);
                pool.release(connection);
                return result;
            } catch (err) {
                const error = toError(err);
                // The connection may be broken, or inside a failed transaction
                if (connection) pool.discard(connection);
                // SQLSTATE 08: connection lost, so the idle ones are lost too
                if (/^08/.test(error.code)) pool.discardIdle();
                throw error;
            }
        };

        node.on('close', function (done) {
            pool.close().then(() => done(), done);
        });
    }
    RED.nodes.registerType('epsql-CN', EpsqlConnection, {
        credentials: {
            username: { type: 'text' },
            password: { type: 'password' }
        }
    });

    // ---------- Query ----------

    function EpsqlQuery(config) {
        RED.nodes.createNode(this, config);

        const node = this;
        const connection = RED.nodes.getNode(config.epsqlCN);
        // Flows saved before 0.1.0 always used templates
        const useTemplate = config.template !== false;
        const outField = config.outField || 'payload';
        const paramsField = config.paramsField || 'params';
        let running = 0;

        function getQuery(msg) {
            let sql = config.query || '';
            if (useTemplate) sql = mustache.render(sql, msg);
            if (!sql.trim()) sql = msg.payload;
            if (typeof sql !== 'string' || !sql.trim()) {
                throw new Error('There is no query, in the node or in msg.payload');
            }
            return sql;
        }

        function getParams(msg) {
            const params = RED.util.getMessageProperty(msg, paramsField);
            if (params === undefined || params === null) return undefined;
            if (!Array.isArray(params)) throw new Error('msg.' + paramsField + ' must be an array');
            return params.length ? params : undefined;
        }

        node.on('input', async function (msg, send, done) {
            running++;
            node.status({ fill: 'blue', shape: 'dot', text: 'running' });
            try {
                if (!connection) throw new Error('No connection is configured');
                const result = await connection.query(getQuery(msg), getParams(msg));
                RED.util.setMessageProperty(msg, outField, toRows(result), true);
                // Rows changed by INSERT, UPDATE or DELETE
                msg.rowCount = fromBigInt(result.count);
                running--;
                if (!running) node.status({});
                send(msg);
                done();
            } catch (err) {
                running--;
                node.status({ fill: 'red', shape: 'ring', text: 'error' });
                done(err);
            }
        });

        node.on('close', function () {
            node.status({});
        });
    }
    RED.nodes.registerType('epsql', EpsqlQuery);
};
