'use strict';

const IDLE_TIMEOUT = 60000;

// Small connection pool. The one in odbc 2.x stops opening connections after
// some failed attempts, so it does not recover when the database comes back.
module.exports = class Pool {
    constructor(open, max, idleTimeout) {
        this.open = open;
        this.max = max;
        this.idleTimeout = idleTimeout || IDLE_TIMEOUT;
        this.size = 0;
        this.idle = [];
        this.waiting = [];
        this.closed = false;
    }

    async acquire() {
        if (this.closed) throw new Error('The connection is closed');

        const item = this.idle.pop();
        if (item) {
            clearTimeout(item.timer);
            return item.connection;
        }
        if (this.size >= this.max) {
            return new Promise((resolve, reject) => this.waiting.push({ resolve, reject }));
        }

        this.size++;
        let connection;
        try {
            connection = await this.open();
        } catch (err) {
            this.size--;
            this.next();
            throw err;
        }
        if (this.closed) {
            this.discard(connection);
            throw new Error('The connection is closed');
        }
        return connection;
    }

    release(connection) {
        if (this.closed) {
            this.discard(connection);
            return;
        }
        const waiter = this.waiting.shift();
        if (waiter) {
            waiter.resolve(connection);
            return;
        }
        const item = { connection };
        item.timer = setTimeout(() => {
            this.idle.splice(this.idle.indexOf(item), 1);
            this.discard(connection);
        }, this.idleTimeout);
        item.timer.unref();
        this.idle.push(item);
    }

    // Closes a connection instead of using it again
    discard(connection) {
        this.size--;
        this.next();
        return Promise.resolve().then(() => connection.close()).catch(() => {});
    }

    discardIdle() {
        return Promise.all(this.idle.splice(0).map((item) => {
            clearTimeout(item.timer);
            return this.discard(item.connection);
        }));
    }

    // Gives a free place to the next one waiting
    next() {
        if (this.closed || this.size >= this.max) return;
        const waiter = this.waiting.shift();
        if (waiter) this.acquire().then(waiter.resolve, waiter.reject);
    }

    close() {
        this.closed = true;
        this.waiting.splice(0).forEach((waiter) => waiter.reject(new Error('The connection is closed')));
        return this.discardIdle();
    }
};
