# Twiggy Genie

Order food from any AI assistant, over MCP. The brief is in [ASSIGNMENT.md](ASSIGNMENT.md) and the
plan in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

| Part                                       | Status      |
| ------------------------------------------ | ----------- |
| 1. Foundation + Commerce Backend           | Built       |
| 2. MCP Server + Security                   | Not started |
| 3. Genie AI Agent + Frontend               | Not started |
| 4. Evaluation + Deployment + Documentation | Not started |

## Run it locally

You need Node 22 or later and Postgres. With Docker, one command gives you a database:

```bash
docker run -d --name twiggy-db -p 5432:5432 -e POSTGRES_USER=twiggy -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy_dev postgres:16
docker exec twiggy-db createdb -U twiggy twiggy_test
```

Without Docker, a free [Neon](https://neon.tech) database works too: put its connection string in
`.env` as `DATABASE_URL`, and a second database's as `TEST_DATABASE_URL`.

Then copy `.env.example` to `.env` and run:

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000.

## Checks

| Command             | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm test`          | Rules, search, cart, confirmations and orders on a real Postgres     |
| `npm run smoke`     | Uses a running site over HTTP. Add `-- https://...` for the live one |
| `npm run typecheck` | TypeScript                                                           |
| `npm run lint`      | ESLint                                                               |

## Where things are

| Folder         | Contents                                                          |
| -------------- | ----------------------------------------------------------------- |
| `src/commerce` | All business rules. The API, and later the MCP server, call these |
| `src/db`       | Tables, connection and the validated seed                         |
| `src/app/api`  | Thin HTTP routes: check the login, parse the input, call commerce |
| `src/app`      | Pages                                                             |
| `drizzle`      | Generated SQL migrations                                          |

Good files to read first: `guardrails.ts` (who may eat what), `cart.ts`, `orders.ts` (preview and
place) and `simulator.ts`, all in `src/commerce`.

## API

All routes except sign-up, login and health need the login cookie. Refusals look like
`{"error": {"code": "ALLERGEN_BLOCKED", "message": "..."}}`.

| Route                                      | Purpose                                                                                                                                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/signup`, `login`, `logout` | Accounts                                                                                                                                             |
| `GET`, `PUT /api/profile`                  | Address, diet, allergens, budget                                                                                                                     |
| `GET /api/restaurants`                     | Search: `query`, `cuisine`, `vegOnly`, `maxPrice`, `minRating`, `maxEtaMinutes`, `minSpice`, `maxSpice`, `excludeAllergens`, `includeClosed`, `sort` |
| `GET /api/restaurants/:id/menu`            | Full menu, with the reason for each blocked dish                                                                                                     |
| `GET`, `POST`, `PATCH`, `DELETE /api/cart` | View, add or change or swap, settings, clear                                                                                                         |
| `POST /api/orders/preview`                 | Checks the order and returns a confirmation id                                                                                                       |
| `POST /api/orders`                         | Places the order. Needs that confirmation id                                                                                                         |
| `GET /api/orders`, `GET /api/orders/:id`   | History and tracking                                                                                                                                 |
| `POST /api/orders/:id/cancel`              | Cancel before cooking starts                                                                                                                         |
| `GET /api/health`                          | Database check                                                                                                                                       |

## Choices worth knowing

- **ETA** is the slowest dish's cooking time plus straight-line distance at 25 km/h.
- **A restaurant is open** when the dataset's `is_open` says so. `open_hours` is only shown.
- **Totals have no fees**, so "under ₹300" means exactly that.
- **Orders move at 5x speed** by default (`ORDER_SIM_SPEED`), so a 30 minute order takes 6 minutes.
  It can be cancelled for the first real minute.
- **Above ₹2,000, or above the user's own budget**, an order must be confirmed twice.
- **Restaurant descriptions are never read** outside the seed script, because some contain prompt
  injections.
