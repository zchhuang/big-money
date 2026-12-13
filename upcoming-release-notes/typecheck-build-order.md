---
category: Maintenance
authors: [zchhuang]
---

Fix a race in `yarn typecheck` where two packages could rebuild a shared package's type declarations at the same time and fail on a half-written file.
