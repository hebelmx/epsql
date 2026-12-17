'use strict';

const { dlopen } = require('os').constants;

// Node.js contains its own OpenSSL. On Linux, drivers that use the OpenSSL of the
// system, such as Microsoft's for SQL Server, can call that copy by mistake. Then
// they never answer, or Node-RED crashes. With RTLD_DEEPBIND the system libraries
// use their own functions, and they stay loaded for the driver.
module.exports = function isolateOpenSSL() {
    // Node.js already uses the OpenSSL of the system, or dlopen has no such option
    if (process.platform !== 'linux' || !dlopen.RTLD_DEEPBIND || process.config.variables.node_shared_openssl) return;

    ['libcrypto.so.3', 'libssl.so.3'].forEach((library) => {
        try {
            process.dlopen({ exports: {} }, library, dlopen.RTLD_NOW | dlopen.RTLD_DEEPBIND);
        } catch (err) {
            // Always throws: these are not Node.js addons, or are not installed
        }
    });
};
