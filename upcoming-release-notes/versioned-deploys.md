---
category: Maintenance
authors: [zchhuang]
---

Give every deploy its own version and a changelog entry: `yarn version:bump` writes CHANGELOG.md, takes `major` for big changes, and the server's `deploy` refuses a version that did not move up.
