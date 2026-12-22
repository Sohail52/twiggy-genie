# Twiggy Genie

Order food from any AI assistant, over MCP. The brief is in [ASSIGNMENT.md](ASSIGNMENT.md) and the
plan in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

| Part                                       | Status      |
| ------------------------------------------ | ----------- |
| 1. Foundation + Commerce Backend           | Built       |
| 2. MCP Server + Security                   | Built       |
| 3. Genie AI Agent + Frontend               | Built       |
| 4. Evaluation + Deployment + Documentation | Not started |

## Run it locally

You need Node 22 or later and Postgres. With Docker, one command gives you a database:

```bash
docker run -d --name twiggy-db -p 5432:5432 -e POSTGRES_USER=twiggy -e POSTGRES_PASSWORD=twiggy -e POSTGRES_DB=twiggy_dev postgres:16
docker exec twiggy-db createdb -U twiggy twiggy_test
```

Without Docker, a free [Neon](https://neon.tech) database works too: put its connection string in
`.env` as `DATABASE_URL`, and a second database's as `TEST_DATABASE_URL`.

Genie needs a free Gemini API key from https://aistudio.google.com/apikey, as
`GOOGLE_GENERATIVE_AI_API_KEY`. Everything except the chat works without it.

Then copy `.env.example` to `.env`, fill it in and run:

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

Open http://localhost:3000.

## Use the MCP server

The server is at `/mcp` (Streamable HTTP) and needs a bearer token for every request.

**Get a test token.** This creates a fresh user with the profile you send. The token lasts 24 hours.

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

`diet` is `veg`, `jain`, `eggetarian` or `nonveg`. `allergens` can be `dairy`, `egg`, `gluten`,
`peanut`, `shellfish`, `soy` and `tree_nut`, or everyday words such as "milk". Unknown ones are
refused, because the menus could not be checked for them.

**Get a token for your own account.** Log in and open **Connect**. The page also shows ready-made
settings for Claude Desktop, Cursor, Claude Code and MCP Inspector.

**Try it with MCP Inspector:**

```bash
npx @modelcontextprotocol/inspector --cli http://localhost:3000/mcp --transport http --method tools/list --header "Authorization: Bearer YOUR_TOKEN"
```

| Tool                 | Purpose                                                              |
| -------------------- | -------------------------------------------------------------------- |
| `search_restaurants` | Dishes the user can safely eat, with filters, and what was left out  |
| `get_menu`           | A full menu, with the reason for each blocked dish                   |
| `add_to_cart`        | Add, set a quantity, remove (set to 0), swap, or switch restaurant   |
| `view_cart`          | Items, total, delivery time, diet and budget                         |
| `preview_order`      | Checks everything and returns a confirmation id, good for 10 minutes |
| `place_order`        | Needs that id. Large orders return a second id and a second question |
| `track_order`        | Status and history                                                   |
| `cancel_order`       | Until cooking starts                                                 |

### What keeps it safe

- **The user comes from the token.** No tool accepts a user id or an address.
- **The confirmation id lives in the database,** tied to one user, cart version, price and address.
  It expires, works once, and is claimed in the same transaction that creates the order. A prompt can
  be talked around; a missing row cannot.
- **Injected text never leaves the database.** Restaurant descriptions are not read by any query.
- **The limit of this:** the server can prove that a preview happened, not that a person said yes in
  someone else's assistant. The tool descriptions ask for it. Genie enforces it in code.

## Genie, the chat

Log in and the first page is Genie. Try "something spicy under 400", then "make it two", then "yes".
Tool calls appear as readable lines that open to show the exact data, the cart updates beside the
chat, and a placed order is tracked live inside it.

One message is handled like this:

1. The server saves the message and takes any order that was waiting for a yes out of the
   conversation. So a preview can only be approved by the very next message.
2. **A plain yes to a waiting order never reaches the model.** Code recognises it, from a strict list
   of words in English and Hinglish, and places the order.
3. Anything else goes to the model, which gets the live cart, profile and past orders. It calls the
   same `/mcp` server as any other assistant, with a token made for that one message. It may take up
   to 10 steps.
4. The model never gets `place_order` and never sees a confirmation id. When it previews an order, the
   loop stops and the server writes the question itself. A large order gets a second question.

If the main model is overloaded or out of quota, a second one takes over. If both fail, Genie says so
and the cart stays as it was. Each reply records its model, tokens, tool calls and time.

## Checks

| Command             | What it does                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm test`          | Rules, search, cart, confirmations, orders, `/mcp` and Genie with a scripted model, on a real Postgres |
| `npm run smoke`     | Uses a running site over HTTP. Add `-- https://...` for the live one                                   |
| `npm run contract`  | Plays the graders: eval tokens, `/mcp` and 15 checks full of traps. Takes a URL too                    |
| `npm run talk`      | Holds six real conversations with Genie and prints them. Needs the Gemini key                          |
| `npm run typecheck` | TypeScript                                                                                             |
| `npm run lint`      | ESLint                                                                                                 |

## Where things are

| Folder         | Contents                                                                 |
| -------------- | ------------------------------------------------------------------------ |
| `src/commerce` | All business rules. The API and the MCP server call these                |
| `src/mcp`      | The eight tools and their schemas. They only translate to commerce calls |
| `src/genie`    | The agent: the loop, the yes gate, instructions, model fallback, history |
| `src/db`       | Tables, connection and the validated seed                                |
| `src/app/api`  | Thin HTTP routes: check the login, parse the input, call commerce        |
| `src/app`      | Pages                                                                    |
| `drizzle`      | Generated SQL migrations                                                 |

Good files to read first: `src/genie/chat.ts` (one whole turn) and `guardrails.ts` (who may eat what), `cart.ts`, `orders.ts` (preview and
place) and `simulator.ts`, all in `src/commerce`.

## API

All routes except sign-up, login, health and the eval token need the login cookie. Refusals look like
`{"error": {"code": "ALLERGEN_BLOCKED", "message": "..."}}`.

| Route                                               | Purpose                                                                                                                                              |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/signup`, `login`, `logout`          | Accounts                                                                                                                                             |
| `GET`, `PUT /api/profile`                           | Address, diet, allergens, budget                                                                                                                     |
| `GET /api/restaurants`                              | Search: `query`, `cuisine`, `vegOnly`, `maxPrice`, `minRating`, `maxEtaMinutes`, `minSpice`, `maxSpice`, `excludeAllergens`, `includeClosed`, `sort` |
| `GET /api/restaurants/:id/menu`                     | Full menu, with the reason for each blocked dish                                                                                                     |
| `GET`, `POST`, `PATCH`, `DELETE /api/cart`          | View, add or change or swap, settings, clear                                                                                                         |
| `POST /api/orders/preview`                          | Checks the order and returns a confirmation id                                                                                                       |
| `POST /api/orders`                                  | Places the order. Needs that confirmation id                                                                                                         |
| `GET /api/orders`, `GET /api/orders/:id`            | History and tracking                                                                                                                                 |
| `GET /api/orders/:id/events`                        | Pushes each new status as it happens (server-sent events)                                                                                            |
| `POST /api/chat`                                    | One message to Genie, streamed back. Takes the login or a bearer token                                                                               |
| `POST /api/orders/:id/cancel`                       | Cancel before cooking starts                                                                                                                         |
| `GET`, `POST /api/tokens`, `DELETE /api/tokens/:id` | Tokens for your own MCP clients                                                                                                                      |
| `POST /api/eval/token`                              | Fresh test user and token. No login needed                                                                                                           |
| `GET /api/health`                                   | Database check                                                                                                                                       |

## Choices worth knowing

- **ETA** is the slowest dish's cooking time plus straight-line distance at 25 km/h.
- **A restaurant is open** when the dataset's `is_open` says so. `open_hours` is only shown.
- **Totals have no fees**, so "under ₹300" means exactly that.
- **Orders move at 5x speed** by default (`ORDER_SIM_SPEED`), so a 30 minute order takes 6 minutes.
  It can be cancelled for the first real minute.
- **Above ₹2,000, or above the user's own budget**, an order must be confirmed twice.
- **Restaurant descriptions are never read** outside the seed script, because some contain prompt
  injections.
