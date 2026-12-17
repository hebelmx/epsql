node-red-contrib-epsql
=====================
[![Test](https://github.com/hebelmx/epsql/actions/workflows/test.yml/badge.svg)](https://github.com/hebelmx/epsql/actions/workflows/test.yml)

A Node-RED node to query databases through ODBC. Useful for databases without their own Node-RED node, such as older plant and ERP systems.

> **Security:** versions before 0.1.0 wrote the database password to the Node-RED log. If you used one, check your old logs and change that password.

Install
-----------

1. Install the ODBC driver manager and the driver for your database. On Debian or Ubuntu:

        sudo apt install unixodbc

   Windows already includes the driver manager.

2. Run the following command in your Node-RED user directory - typically `~/.node-red`

        npm install node-red-contrib-epsql

Requires Node.js 20 and Node-RED 3 or later.

Connection
-----------

* **DSN:** the name of a data source in `/etc/odbc.ini` or in the Windows ODBC administrator.
* **Connection string:** connects without a DSN, for example `Driver={ODBC Driver 18 for SQL Server};Server=192.168.1.23,1433;Database=production`.

Enter the user and password in their own fields, so Node-RED stores them encrypted.

Queries
-----------

Use `?` for values that come from messages:

        INSERT INTO readings (tag, value) VALUES (?, ?)

with the values in `msg.params`:

        msg.params = ["TT-101", 72.5];

The rows are sent in `msg.payload` as an array of objects, and the number of changed rows in `msg.rowCount`. If a query fails, use a Catch node to handle the error.

Mustache templates such as `{{{payload.table}}}` are optional. They insert the text as it is, so only use them with values you trust.

SQL Server
-----------

On Linux, use [Microsoft's ODBC driver](https://learn.microsoft.com/sql/connect/odbc/linux-mac/installing-the-microsoft-odbc-driver-for-sql-server).

* Driver 18 checks the certificate of the server. If the error says *certificate verify failed*, install a trusted certificate on the server. On a trusted network you can add `TrustServerCertificate=yes` to the connection string instead.
* If the error is *Invalid Descriptor Index*, put `VARCHAR(MAX)`, `NVARCHAR(MAX)`, `VARBINARY(MAX)` and `XML` columns last in the `SELECT`.
* Start stored procedures with `SET NOCOUNT ON`. Otherwise the node can return the number of changed rows instead of your rows.
* Only the first result of a query is returned.
* Write dates in `msg.params` as text, for example `"2026-01-31 14:30:00"`.
* The FreeTDS driver connects, but does not support `msg.params`.

Tested databases
-----------

The automated tests run with the SQLite and PostgreSQL drivers. They also pass with SQL Server 2022 and Microsoft's driver 18 on Debian 12 and 13, but that test is run by hand. Other ODBC drivers should work, but have not been tested yet. Reports are welcome in the [issues](https://github.com/hebelmx/epsql/issues).

Upgrading from 0.0.x
-----------

* Existing flows keep their DSN, user, password and templates.
* Errors now go to Catch nodes. Before, a connection error was sent as `msg.payload`.
* *Result to* now works. Before, the result always went to `msg.payload`, so check this field.
* The *Server* and *Use Encryption* fields are gone, because they were never used. Set these options in the DSN or the connection string.

Credits
-----------

Based on [node-red-contrib-mssql](https://github.com/redconnect-io/node-red-contrib-mssql) by Redconnect. Uses [odbc](https://github.com/IBM/node-odbc) by IBM.

License
-----------
[MIT](LICENSE)
