Version: 0.1.0
------------
- [SECURITY] The password is no longer written to the log (#3)
- [BUGFIX] Works with odbc 2.x (#4)
- [BUGFIX] Errors go to Catch nodes, and connections are used again and closed (#5)
- [FEATURE] Query parameters with `?` and `msg.params`. Templates are off by default in new nodes (#6)
- [BUGFIX] "Result to" works, and connections can use a connection string instead of a DSN (#7)
- [FEATURE] `msg.rowCount` has the number of changed rows
- [CHANGE] Requires Node.js 20 and Node-RED 3 or later
