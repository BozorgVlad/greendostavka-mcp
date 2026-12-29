# greendostavka-mcp

[Русский](README.md) | **English**

Unofficial local MCP server for [green-dostavka.by](https://green-dostavka.by), a grocery delivery service in Belarus. MCP is a way to give an agent such as Claude or Codex new tools. With this server the agent searches for products, reads past purchases, fills the cart and chooses a saved delivery address. It never places or pays for an order: you do that yourself on the site.

New work goes into [beldostavki-mcp](https://github.com/BozorgVlad/beldostavki-mcp), which does the same for three stores at once (Edostavka, Gippo, Green). This server is still useful if you need only Green and a small code base, or if you already have it connected and it is enough for you.

This project is not affiliated with Green. It uses the site's internal API, that is, the requests that the page itself sends. The site may change them without notice.

Tool descriptions, messages and product data are in Russian. You can talk to your agent in any language, but product searches should be in Russian.

## Installation

You need Node.js 22+ and git.

```bash
git clone https://github.com/BozorgVlad/greendostavka-mcp.git
cd greendostavka-mcp
npm ci
npm run build
```

Then connect the server. The command is `node`, the argument is the full path to `dist/src/index.js`.

```bash
# Claude Code
claude mcp add --scope user greendostavka -- node "<path>/greendostavka-mcp/dist/src/index.js"
# Codex
codex mcp add greendostavka -- node "<path>/greendostavka-mcp/dist/src/index.js"
```

After that, open a new session of the agent. In other programs that support local MCP servers, use the same command and argument.

## Examples

Say it in your own words:

- "Put together a week of groceries for three, about 150 roubles"
- "Look at what I usually buy and put it in the cart"
- "I want to make borscht for four, get everything I need"
- "Deliver to my second address"

## Tools

| Tool | What it does | Login |
|---|---|---|
| `login` | opens a sign-in page in your browser and saves the login | |
| `search_products` | searches for a list of up to 20 queries: price, stock, pack size, pages, sorting by price | not needed |
| `get_product` | product card: description, nutrition, storage, manufacturer, country | not needed |
| `get_orders` | products of the latest purchases (up to 20), both deliveries and in-store ones made with a Green card | required |
| `get_cart` | cart, approximate total, address | required |
| `update_cart` | sets the final quantity, 0 removes the product | login and address required |
| `get_delivery_address` | active and saved addresses, the store | required |
| `set_delivery_address` | makes one of the saved addresses active | required |

If an addition fails or the quantity differs, the server keeps items marked for removal. Check the cart before requesting removal separately.

The Green site has no reviews, so there are none here. The server does not create new addresses: you add them yourself on the site.

## Signing in

There is no separate step: when the cart is needed, the agent calls `login`. A page at `http://127.0.0.1:…` opens in your usual browser. The server itself shows it, and it can be reached only from your computer. Enter your phone number and the SMS code there, and the server passes them to the site. The agent sees neither the number, nor the code, nor the saved login.

- If the tab did not open, ask the agent for the link.
- The page works for 10 minutes and allows at most five SMS and five attempts to enter a code. After that the agent has to start the login again.
- Belarusian mobile numbers are accepted: codes 25, 29, 33 and 44.

The same without an agent: `npm run login`.

The login is kept in `~/.greendostavka-mcp/session`, and beldostavki-mcp uses the same file. It gives access to your account, so treat it like a password. To sign out, delete the file. To switch accounts, run `npm run login` and sign in with another number.

The contents of the cart, the address with the flat number and past purchases get into the model's context. The phone number, full name, entrance, floor and intercom code are not passed on.

## What to know

### The site can overwrite the filled cart

The site keeps a copy of the cart in the browser. If that copy is not empty, opening the page sends it to Green over the cart the agent filled. This cannot be turned off. There are two ways out:

- open the site in a private window and sign in there again;
- empty the cart on the site first, then ask the agent to fill it and reload the page.

The agent gets this warning after every change of the cart. The site has no separate cart page: the cart opens with the «Корзина» (Cart) button in the header.

### Change the cart from one place

Green replaces the whole cart on every write. Inside one server, changes run one after another. But if two agents change the cart at the same time, each has its own server, and the products of one of them can be lost. So do not connect this server together with beldostavki-mcp if that one works with Green too.

### Prices and the store

- Prices and stock depend on the store. For delivery it is decided by the zone around the active address, as on the site. If the address is outside every zone, the store recorded in the address is used. For pickup it is the pickup store.
- Without a login or an address, the server shows the default store and says so.
- The Green card price is applied if a card is linked to the account. If not, it is shown separately.

### Goods sold by weight and the total

- Quantity is always a whole number. For goods sold by weight it is the number of packs, while the price is per kilogram.
- The total is approximate: the goods are weighed at the store. If a pack is 0.8 to 1.5 kg, the site may give the upper limit for the calculation, and the total comes out too high.
- Delivery is not in the total. The site adds bags and containers for ready meals by itself. Bags that are already in the cart are counted in the total.

### Search

- Short queries work better: «молоко 2,5%» rather than «молоко 2,5% 1 л». Extra words narrow the results.
- When sorting by price, less suitable products may come first.
- The site's search runs on an external service, Diginetica, and the server uses the same one. It receives the query text and the store number, but not your login.

### What only beldostavki-mcp has

Comparing a shopping list between stores, bringing an earlier cart back, delivery terms, switching accounts through the agent and, on Windows, protection from several programs writing at once. Green alone can be connected there too, with `--stores green`. On the other hand, this server shows up to 20 past purchases at a time, that one up to 8.

## Limits

- The server does not place or pay for an order, does not choose a delivery time and does not show the cost of delivery or coupons.
- It does not create new addresses, only switches between saved ones.
- At a time: up to 20 search queries with 30 products each, up to 50 products in a cart change, up to 20 past purchases.
- Signing in: a Belarusian mobile number only, 10 minutes, five SMS and five attempts at the code.
- The server can neither see nor clear the copy of the cart in your browser.
- An earlier cart cannot be brought back: the server does not keep it.
- Two agents that change the cart at the same time can erase each other's products, and the answer will still be `ok`.
- If the site changes, the server may stop working until it is updated.

## How it works

The agent calls a tool, `index.ts` checks the parameters, `green.ts` decides what to request, and `api.ts` sends requests to the site one at a time.

| File | What it is responsible for |
|---|---|
| `src/index.ts` | MCP tool descriptions and startup |
| `src/green.ts` | products, cart, purchases, addresses, choice of the store |
| `src/api.ts` | requests to the site, queue, errors |
| `src/login.ts` | the sign-in page |
| `src/token.ts` | the file with the login |
| `src/errors.ts` | errors the model can understand |

Main safeguards:

- **Cart.** Before writing, the server reads the cart and sends all of it, so that other products are not lost. Then it reads the cart again and reports on each product: `ok` (as many as asked), `adjusted` (another quantity) or `failed` (not changed). If the check fails, the agent is warned to call `get_cart` first.
- **Stock and limits.** The site accepts any product number and any quantity, even 9999 pieces. So the server itself checks the stock and the order limit, `limitInOrder`. For goods sold by weight the site gives this limit in grams, and the server converts it to packs.
- **An order being edited.** If you are changing an already placed order on the site, the server leaves the cart alone.
- **Login.** It is sent only to green-dostavka.by. Search and product cards are requested without it.
- **Prices in search.** Diginetica supplies the product numbers, their order and the total count. Prices and stock are requested from Green for the right store. The site's own `products/search/` is not suitable: it matches almost the whole catalog and answers some phrases with error 500.

Checked on the live site on 23 December 2026: signing in by SMS, search, product cards, purchases, addresses and reading the cart. Writing the cart was checked too, but before the last fixes; after them only on a fake site. Not checked: switching to a different address (only choosing the current one again) and whether Green's mobile app overwrites the cart. The pack weight in old purchases may be inaccurate: the site seems to return today's.

## Development

```bash
npm run build   # builds dist
npm test        # builds dist and runs the tests
```

The tests use a fake site and send nothing to Green.

The reasons behind the design are in [docs/decisions](docs/decisions/README.md).

## License

[MIT](LICENSE)
