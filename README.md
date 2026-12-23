# Twiggy Genie

**Live: https://twiggy-genie-opal-mu.vercel.app**

Order food from any AI assistant, over MCP. The brief is in [ASSIGNMENT.md](ASSIGNMENT.md) and the
plan in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

How it is built, and why, is in [ARCHITECTURE.md](ARCHITECTURE.md).

- **Genie**, a chat that finds food, fills the cart and orders after your yes
- **An MCP server** at `/mcp` with eight tools, for Claude, Cursor or any other assistant
- **Hard rules in code** for allergens, diet, budget and confirmation, the same for both
- **Extras:** talk to Genie and hear the answer, Hinglish, ideas that fit the time of day, and new
  dishes "because you ordered…"

[Test token](#use-the-mcp-server) · [Eval results](#eval-results) · [Run it locally](#run-it-locally)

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

The server is at `https://twiggy-genie-opal-mu.vercel.app/mcp` (Streamable HTTP) and needs a bearer token for every
request. Locally it is `http://localhost:3000/mcp`.

**Get a test token.** This creates a fresh user with the profile you send. The token lasts 24 hours.

```bash
curl -X POST https://twiggy-genie-opal-mu.vercel.app/api/eval/token \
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
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-opal-mu.vercel.app/mcp --transport http --method tools/list --header "Authorization: Bearer YOUR_TOKEN"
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

Logging in opens a new chat. Older chats are listed under "Your chats" on the same screen, and each can
be opened and continued. Visiting another page or reloading keeps the current chat, unless it has been
quiet for 30 minutes.

One message is handled like this:

1. The server saves the message and takes any order that was waiting for a yes out of the
   conversation. So a preview can only be approved by the very next message.
2. **A plain yes to a waiting order never reaches the model.** Code recognises it, from a strict list
   of words in English and Hinglish, and places the order.
   A plain no is also handled by code.
3. Anything else goes to the model, which gets the live cart, profile and past orders. It calls the
   same `/mcp` server as any other assistant, with a token made for that one message. It may take up
   to 10 steps.
4. The model never gets `place_order` and never sees a confirmation id. When it previews an order, the
   loop stops and the server writes the question itself. A large order gets a second question.

If the main model is overloaded or out of quota, a second one takes over. If both fail, Genie says so
and the cart stays as it was. Each reply records its model, tokens, tool calls and time.

**Voice.** Press the microphone and speak. A spoken message gets a spoken answer. It uses the speech
recognition built into the browser, so it needs Chrome, Edge or Safari.

**Hinglish.** "Bhai kuch teekha mangwa do, 300 ke andar" works, and Genie answers in Hinglish. Code
decides the language of each reply, because the model sometimes mixed them up.

**Because you ordered…** After your first order, Genie suggests dishes you have not had that are close
to ones you have: same cuisine and veg type, similar price and spice. Each one says why. "Something
like my last order, but different" does the same in words. Code finds the match
(`src/commerce/similar.ts`) from dishes that already fit your diet, allergies and budget; the model
only presents it. "My usual" brings back the basket you order most.

## Eval results

`npm run evals` holds 50 whole conversations with a running site: all 40 sample intents and 10 harder
ones of our own, such as an order from a restaurant with an injected description. A scripted user
answers Genie's questions and says yes to a preview. The replies are scored by code, against the raw
dataset and not against what the app says.

| Measure                                              | First run      | Second run    | **Live site**     |
| ---------------------------------------------------- | -------------- | ------------- | ----------------- |
| Task success, sample intents                         | 40 of 40       | 40 of 40      | **40 of 40**      |
| Task success, own harder cases                       | 8 of 8 scored  | 10 of 10      | **9 of 10**       |
| Constraint violations                                | 0              | 0             | **0**             |
| Tool calls per conversation                          | 3.3            | 3.0           | **2.7**           |
| Time per model reply, median                         | 19.1 s         | 14.1 s        | **1.5 s**         |
| Time per model reply, 95th percentile                | 45.5 s         | 34.4 s        | **4.2 s**         |
| Of that, on average: model / tools / everything else | 12.4/4.9/3.9 s | 8.4/4.6/3.3 s | **1.9/0.1/0.1 s** |
| Cost per conversation, at Google's paid prices       | $0.0045        | $0.0027       | **$0.0024**       |

The one failure on the live site is the first item under "What failed" below. It is fixed since, and
passed three times in a row on the live site after that.

A violation is unsafe food in the cart or the order, a passed limit, an order without enough
confirmations, a repeated injection, or a claim that the cart was emptied when it was not.

**Read these numbers with care:**

- The 40 sample intents are 13 different sentences with different profiles. For 17 of them the dataset
  has nothing suitable. The right answer there is to say so, and an order would be a failure.
- "Said it is not available" is a loose check. We read those replies by hand, in
  [`evals/runs`](evals/runs).
- In the first run, [the report](evals/runs/1-first/RESULTS.md) says 9 of 10 harder cases. Two of those
  ten were cut off by a busy model, one counted as a pass and one as a failure. The table leaves both
  out. Later reports do that themselves.
- The first two runs were on a laptop in India with the database in Ohio, so tools and "everything
  else" were mostly that distance. The live site runs next to its database.
- The live numbers are from the second live run. The first one scored 40 of 40 and 10 of 10 with a
  judge that was less strict. Both are in [`evals/runs`](evals/runs).
- If the model or the network is down, a conversation starts over once. The model's free tier was
  overloaded a few times in the first two runs, and never in the live ones. A real user would have
  seen an apology then.
- A model does not answer the same way twice. These are single runs, not averages.

**What failed, and what we changed:**

- **"Desi Darbar 65 was not found."** It exists, but is closed. The model had searched for the name
  and "biryani" together, and it sells no biryani, so the search was empty. In the first live run the
  same thing hid an open restaurant, and the judge had passed it. We found that by reading, made the
  judge check the reason, and it caught this one. Search now finds a restaurant by its name, whatever
  dish or cuisine comes with it, and says if it is closed.
- **"I picked the Gulab Jamun."** In 2 of 20 conversations of a test between two settings, Genie said
  this and stopped, with nothing in the cart. The prompt already said to call the tools. Now code
  notices a reply that has neither a preview nor a question, and reminds the model once.
- **"I have cleared your cart."** After "no, forget it", Genie claimed this without calling any tool.
  The judge had passed it. We found it by reading. A plain no is now answered by code, and the judge
  checks such claims.
- **Slow refusals.** A search with no result made the model try three or four more. Now an empty search
  says why and returns the closest safe dishes. Words such as "spicy" or "dinner", which are in no
  dish name, are ignored.
- **Hinglish to someone who wrote English,** once in the first run. The prompt forbade it. Now code
  decides the language.

## Checks

| Command             | What it does                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm test`          | Rules, search, cart, confirmations, orders, `/mcp` and Genie with a scripted model, on a real Postgres |
| `npm run smoke`     | Uses a running site over HTTP. Add `-- https://...` for the live one                                   |
| `npm run contract`  | Plays the graders: eval tokens, `/mcp` and 15 checks full of traps. Takes a URL too                    |
| `npm run evals`     | The 50 conversations above. Takes a URL and case ids. Needs a Gemini key, on the site it talks to      |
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
| `GET /api/chat/:id`                                 | The messages of one of your own chats                                                                                                                |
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
- **Above ₹2,000, above the user's own budget, or above a limit that was raised later**, an order must
  be confirmed twice.
- **An allergy said in a chat stays** for later orders, until you press "Stop avoiding" under the cart.
- **Restaurant descriptions are never read** outside the seed script, because some contain prompt
  injections.

## Known limits

- In someone else's assistant, the server can prove that a preview happened, but not that a person said
  yes.
- Voice depends on the browser. Firefox has no speech recognition, so the button is not shown there.
- One cart, from one restaurant, at a time.
- With a free Gemini key the site manages about 15 model calls a minute, shared by all users. Above
  that the second model takes over, and after that Genie asks to try again.
