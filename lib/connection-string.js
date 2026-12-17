'use strict';

// Values with special characters go between braces, with } doubled
function quote(value) {
    const text = String(value);
    return /[;{}=\[\]()?*!@,]|^\s|\s$/.test(text) ? '{' + text.replace(/}/g, '}}') + '}' : text;
}

module.exports = function buildConnectionString(config, credentials) {
    const parts = [];

    if (config.mode === 'string') {
        const base = (config.connectionString || '').trim().replace(/;+$/, '');
        if (!base) throw new Error('The connection string is empty');
        parts.push(base);
    } else {
        // Before 0.1.0 the DSN was saved as "driver"
        const dsn = (config.driver || '').trim();
        if (!dsn) throw new Error('The DSN is empty');
        parts.push('DSN=' + dsn);
        if (config.database) parts.push('DATABASE=' + quote(config.database));
    }

    if (credentials.username) parts.push('UID=' + quote(credentials.username));
    if (credentials.password) parts.push('PWD=' + quote(credentials.password));
    return parts.join(';');
};
