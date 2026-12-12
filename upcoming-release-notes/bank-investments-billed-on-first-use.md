---
category: Enhancements
authors: [zchhuang]
---

New bank connections ask permission for investments and loans without turning them on, so Plaid charges for them only once they are used. Self-hosters with an existing `.env.plaid` should empty `PLAID_OPTIONAL_PRODUCTS` and set `PLAID_CONSENTED_PRODUCTS=investments,liabilities` to get this
