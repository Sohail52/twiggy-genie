# Architecture

One Next.js app and one Postgres database. Two kinds of assistant use it, and both come in through the
same door.

```mermaid
flowchart TD
  outside["Claude, Cursor, MCP Inspector"] -- bearer token --> mcp
  browser["Browser"] -- login cookie --> chat["Genie: /api/chat"]
  browser -- login cookie --> rest["REST API: /api/*"]
  chat -- "bearer token for one message" --> mcp["MCP server: /mcp, eight tools"]
  chat <--> llm["Gemini, with a second model as fallback"]
  mcp --> commerce
  rest --> commerce["Commerce layer: every business rule"]
  commerce --> db[("Postgres")]
```

- **`src/commerce` holds every rule.** The MCP server and the REST API only translate. A rule fixed
  there is fixed for the website, for Genie and for every outside assistant.
- **Genie is a client of its own MCP server.** It gets no private shortcut, so each chat message also
  tests what outside assistants use.

## How an order is confirmed

```mermaid
sequenceDiagram
  participant U as User
  participant S as Server code
  participant M as Model
  participant T as MCP tools
  U->>S: "chicken biryani for two"
  S->>M: message, live cart, profile
  M->>T: search, add_to_cart, preview_order
  T-->>S: cart and confirmation id
  Note over S: keeps the id, stops the model,<br/>writes the question itself
  S-->>U: "2 × Chicken Biryani, ₹456. Shall I place this order?"
  U->>S: "yes"
  Note over S: the model is not called
  S->>T: place_order with the id
  T-->>U: order placed, tracked live
```

There are two gates, and neither depends on the model behaving well.

**Gate 1, for every client: the confirmation id.** `preview_order` stores a random id with the user, the
cart version and a hash of the dishes, prices, total and address. `place_order` locks the cart and, in
one transaction, checks that the id exists, belongs to this user, is under 10 minutes old, is unused
and still matches the cart. It runs all food rules again, marks the id as used and creates the order. A
unique index on the order's confirmation id is the backstop against double orders.

**Gate 2, in Genie: the yes.** The model has no `place_order` tool and never sees an id. The server
keeps the waiting order on the conversation. The next message takes it off again, whatever it says.
Only if that message is a plain yes does the server place the order. "Yes but make it two" is not a
plain yes, so it goes to the model and ends in a new preview. A plain no is also answered by code.

**Why the id lives in code and not in the prompt.** A prompt is a request, and text that the model reads
can argue with it. A row that does not exist cannot be argued with. The id also records exactly what the
user agreed to, so a price or cart that changes in between voids the yes.

**The limit of this.** In someone else's assistant, the server can prove that a preview happened, but
not that a person said yes.

**Two questions for large orders.** Above ₹2,000, above the user's own budget, or above a limit that
was raised later ("under 300" and then 500), the first
`place_order` uses up its id and returns a second one with the reasons. Only that one places the order.

## When Genie asks and when it acts

| Situation                                                                     | What it does                                          | Decided by |
| ----------------------------------------------------------------------------- | ----------------------------------------------------- | ---------- |
| Something to search for: a dish, cuisine, price, spice, time                  | Searches first, then talks                            | Prompt     |
| Nothing to search for ("something nice"), or "make it two" with an empty cart | Asks one question with choices                        | Prompt     |
| One clear wish                                                                | Picks the best match, fills the cart, previews        | Prompt     |
| The wish is not available                                                     | Says so and offers one safe dish; does not swap it in | Prompt     |
| An unsafe dish, a closed restaurant, a passed limit                           | Refused, with the reason                              | Code       |
| Placing an order                                                              | Always asks                                           | Code       |
| "I picked the dosa" with no preview behind it                                 | Reminds the model once to finish or ask               | Code       |
| English or Hinglish                                                           | Counts typical words of the last message              | Code       |

The split is deliberate. A wrong decision in the prompt rows costs the user one more message. A wrong
decision in the code rows would cost money or health, so the model does not get to make it.

## Guardrails

| Risk                                  | Protection                                                                                                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allergens and diet                    | `guardrails.ts`, checked in search, cart, preview and order, against the dataset's own fields. Allergies said in the chat are saved too, also for later orders. An assistant can add one but never remove one |
| Limits                                | "Under 300" is saved on the cart, and preview refuses above it. An assistant can raise it, but then an order above the first limit is asked about twice                                                       |
| Injected restaurant descriptions      | No query outside the seed script reads that column, so neither the model nor any client ever receives it                                                                                                      |
| Another user's data                   | The user id comes only from the cookie or token. No tool or route accepts one                                                                                                                                 |
| Stolen database                       | Passwords use scrypt. Tokens and sessions are stored as hashes                                                                                                                                                |
| Other websites using the login cookie | `SameSite=Lax` cookies and a same-origin check on every change                                                                                                                                                |
| An overloaded model                   | A second model takes over, also when the first accepts a call and then fails                                                                                                                                  |
| A runaway or costly model             | At most 10 steps for each message, and limits per user by the minute and day                                                                                                                                  |

## Data

| Tables                                        | Worth knowing                                                                    |
| --------------------------------------------- | -------------------------------------------------------------------------------- |
| `users`, `profiles`, `sessions`, `api_tokens` | Test users from `/api/eval/token` have no password and cannot log in             |
| `restaurants`, `dishes`                       | The dataset with its own ids. The seed checks every row and can be run again     |
| `carts`, `cart_items`                         | One cart for each user. Its version goes up with every change                    |
| `confirmations`                               | What was agreed to, when it expires, and when it was used                        |
| `orders`, `order_items`, `order_events`       | Names, prices and address are frozen when the order is placed                    |
| `conversations`, `messages`                   | Each reply with its tool calls and what it cost, and the order waiting for a yes |

## Live tracking without a worker

An order's status is arithmetic on the time it was placed, so it survives restarts and needs no
background job. `/api/orders/:id/events` is a server-sent event stream that sleeps until the next step
is due and then pushes it. The tracker in the chat listens to it.

## Trade-offs

- **One cart and one restaurant at a time.** It matches how delivery works, and keeps "make it two" clear.
- **The list of words that count as yes is short.** An unusual yes means one more question. That is
  cheaper than an order nobody wanted.
- **Genie calls `/mcp` over HTTP although it runs in the same app.** It costs a few milliseconds for
  each call, and buys one path to test and secure.
- **A small, fast model.** The rules are in code, so the model only has to understand and choose. The
  eval results in the README show what that costs in quality.
- **Distance is a straight line at 25 km/h.** The dataset has coordinates but no roads.
