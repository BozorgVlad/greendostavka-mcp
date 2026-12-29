import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../src/api.js";
import { LoginRequired, ShopError } from "../src/errors.js";
import { Green } from "../src/green.js";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });

const product = (id: number, extra: object = {}) => ({
  id,
  title: `Товар ${id} `,
  unit: "piece",
  weightStep: null,
  limitInOrder: null,
  storeProduct: { price: 300, priceWithSale: 250, isActive: true },
  ...extra,
});

/** Imitates what the live site was seen doing on 2026-12-23. */
interface Options {
  address?: boolean;
  signedIn?: boolean;
  zoneStore?: number | null;
  user?: object;
  cartStatus?: string;
  /** Return a response, or throw, to replace the normal answer. `site.cart` may be changed meanwhile. */
  intercept?: (request: string, site: { cart: { productId: number; quantity: number }[] }, body: any) => Response | undefined;
}
function fakeSite({ address = true, signedIn = true, zoneStore = 21, user = {}, cartStatus = "new", intercept }: Options = {}) {
  const catalog: Record<number, any> = {
    1: product(1),
    2: product(2, { unit: "weight", weightStep: 900, storeProduct: { price: 899, priceWithSale: 899, isActive: true } }),
    3: product(3, { limitInOrder: 5 }),
    // The site gives the limit of weighed goods in grams: 3 packs.
    5: product(5, { unit: "weight", weightStep: 1500, limitInOrder: 4500 }),
    6: product(6, { storeProduct: { price: 1839, priceWithSale: 1839, isActive: true, bonusCardDiscountPrice: 1287, bonusCardDiscountSale: 30 }, filters: [{ key: "discount" }] }),
    7: product(7, { title: undefined, storeProduct: { isActive: true } }),
    4: product(4, { storeProduct: { price: 1, priceWithSale: 1, isActive: false } }),
  };
  // A bag the site added by itself: an update must keep it.
  const site = { cart: [{ productId: 1, quantity: 1 }, { productId: 99, quantity: 1 }] };
  const seen: { method: string; path: string; query: URLSearchParams; cookie?: string; body: any }[] = [];

  const fetchFn = (async (url: URL, init: RequestInit) => {
    const u = new URL(url);
    const path = u.host === "sort.diginetica.net" ? "SEARCH" : u.pathname.replace("/api/v1/", "");
    const cookie = (init.headers as Record<string, string>).Cookie;
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    seen.push({ method: init.method!, path, query: u.searchParams, cookie, body });
    if (!["SEARCH", "stores"].includes(path) && !path.startsWith("products") && !path.startsWith("zones") && !cookie) {
      return json({ status: 401, errors: [{ message: "Unauthorized" }] }, 401);
    }
    const replaced = intercept?.(`${init.method} ${path}`, site, body);
    if (replaced) return replaced;
    switch (`${init.method} ${path}`) {
      case "GET users/me":
        // The store saved with the address is stale: the zone decides.
        return json({ deliveryTypeId: "courier", deliveryAddressId: 7, deliveryAddress: address ? { storeId: 2, locality: "Минск", street: "улица", build: "1", lat: 53.9, lon: 27.5 } : null, ...user });
      case "PATCH users/me":
        return json({});
      case "GET users/me/delivery-addresses":
        return json([{ id: 7, storeId: 2, locality: "Минск", street: "улица", build: "1", apartment: "5", entrance: 2, intercom: "СЕКРЕТ", lat: 53.9, lon: 27.5 }]);
      case "GET zones/by-geo/53.9/27.5":
        return zoneStore ? json({ id: 77, name: "Ближняк", storeId: zoneStore }) : json({ status: 404, errors: [{ field: "lat", message: "ZONE_NOT_FOUND" }] }, 404);
      case "GET stores":
        return json([{ id: 2, name: "Green-2" }, { id: 21, name: "Green-11", additionalAddressInfo: "пр. Партизанский 182" }]);
      case "GET SEARCH":
        // 404 is in the search index but not in the store.
        return json({ totalHits: 9, products: [{ id: "2", price: "0.01" }, { id: "404", price: "1" }, { id: "1", price: "0.01" }] });
      case "GET products":
        return json({ items: u.searchParams.getAll("ids[]").map(Number).filter((id) => catalog[id]).map((id) => catalog[id]) });
      case "GET carts/":
        return json({ id: 5, status: cartStatus, cartProducts: site.cart });
      case "GET carts/5/products":
        return json(site.cart.map((l) => catalog[l.productId]).filter(Boolean));
      case "PUT carts/5/products":
        site.cart = body.products;
        return json({ id: 5, cartProducts: site.cart });
      case "GET orders":
        return json({
          items: [
            { id: 1, isOffline: true, resultSum: 0, submitDateTime: "2026-11-08T22:30:00Z", phoneNumber: "СЕКРЕТ", receiverName: "СЕКРЕТ", shortProducts: [{ ...catalog[2], orderDetail: { quantity: 2 } }] },
          ],
        });
    }
    return json({ status: 404, errors: [{ message: "NOT_FOUND" }] }, 404);
  }) as unknown as typeof fetch;

  const shop = new Green(new Api(() => (signedIn ? "Authorization=user" : undefined), fetchFn));
  return { shop, seen, cart: () => site.cart, puts: () => seen.filter((s) => s.method === "PUT").length };
}

test("search uses the store of the delivery address and never sends the session", async () => {
  const { shop, seen } = fakeSite();
  const r = await shop.search(["молоко"], { limit: 2, page: 3, sort: "cheap" });
  const search = seen.find((s) => s.path === "SEARCH")!;
  assert.equal(search.cookie, undefined);
  assert.equal(search.query.get("regionId"), "21");
  assert.equal(search.query.get("offset"), "4");
  assert.equal(search.query.get("sort"), "PRICE_ASC");
  assert.equal(seen.find((s) => s.path === "products")!.query.get("storeId"), "21");
  assert.equal((r.results[0] as any).notInStore, 1);
  assert.deepEqual(r.store, { id: 21, name: "Green-11", address: "пр. Партизанский 182", deliveryZone: "Ближняк" });
  assert.equal(r.note, undefined);
  // The engine's order, but Green's prices.
  const [weight, piece] = (r.results[0] as { products: any[] }).products;
  assert.deepEqual([piece.name, piece.price, piece.oldPrice, piece.priceUnit], ["Товар 1", 2.5, 3, "шт"]);
  assert.deepEqual([weight.price, weight.priceUnit, weight.packKg, weight.packPrice], [8.99, "кг", 0.9, 8.09]);
});

test("the session is never sent to another host", async () => {
  let sent = false;
  const api = new Api(() => "Authorization=user", (async () => ((sent = true), json({}))) as unknown as typeof fetch);
  await assert.rejects(api.call("GET", "https://sort.diginetica.net/search"));
  assert.equal(sent, false);
});

test("outside every zone the store saved with the address is used, as on the site", async () => {
  const r = await fakeSite({ zoneStore: null }).shop.search(["хлеб"], { limit: 1, page: 1, sort: "relevance" });
  assert.equal(r.store.id, 2);
});

test("without a login or an address, search says the prices are not for the user's address", async () => {
  const guest = await fakeSite({ signedIn: false }).shop.search(["хлеб"], { limit: 1, page: 1, sort: "relevance" });
  assert.equal(guest.store.id, 2);
  assert.match(guest.note!, /Вход не выполнен/);
  const noAddress = await fakeSite({ address: false }).shop.search(["хлеб"], { limit: 1, page: 1, sort: "relevance" });
  assert.match(noAddress.note!, /set_delivery_address/);
});

test("an update sends the whole cart, keeps other lines and checks what the site skips", async () => {
  const { shop, cart } = fakeSite();
  const r = await shop.updateCart([
    { id: 1, quantity: 0 },
    { id: 2, quantity: 2 },
    { id: 3, quantity: 9 },
    { id: 4, quantity: 1 },
    { id: 404, quantity: 1 },
  ]);
  assert.deepEqual(cart(), [{ productId: 1, quantity: 1 }, { productId: 99, quantity: 1 }, { productId: 2, quantity: 2 }, { productId: 3, quantity: 5 }]);
  assert.ok("changes" in r);
  assert.deepEqual(
    r.changes!.map((c) => [c.id, c.status, c.inCart]),
    [[1, "failed", 1], [2, "ok", 2], [3, "adjusted", 5], [4, "failed", 0], [404, "failed", 0]],
  );
  assert.match(r.changes![2]!.reason!, /не больше 5/);
  assert.match(r.changes![3]!.reason!, /нет в этом магазине/);
  // Original 2.50 plus 2 packs of 0.9 kg at 8.99 plus 5 × 2.50; the unknown bag counts as nothing.
  assert.equal(r.cart!.total, 31.18);
});

test("the cart is not touched without an address or a login", async () => {
  const site = fakeSite({ address: false });
  await assert.rejects(site.shop.updateCart([{ id: 1, quantity: 2 }]), (e: ShopError) => /set_delivery_address/.test(e.message));
  assert.ok(!site.seen.some((s) => s.method === "PUT"));
  await assert.rejects(fakeSite({ signedIn: false }).shop.cart(), LoginRequired);
});

test("orders keep products only, never the receiver or phone", async () => {
  const orders = await fakeSite().shop.orders(1);
  assert.doesNotMatch(JSON.stringify(orders), /СЕКРЕТ/);
  assert.deepEqual(orders[0], {
    id: 1,
    date: "2026-11-09",
    kind: "покупка в магазине по карте",
    status: undefined,
    goodsTotal: undefined,
    products: [{ id: 2, name: "Товар 2", quantity: 2, unit: "фасовка ~0.9 кг" }],
  });
});

test("the limit of goods sold by weight is counted in packs, not grams", async () => {
  const { shop, cart } = fakeSite();
  const r: any = await shop.updateCart([{ id: 5, quantity: 4 }]);
  assert.equal(cart().find((l) => l.productId === 5)?.quantity, 3);
  assert.deepEqual([r.changes[0].status, r.cart.items.find((i: any) => i.id === 5).maxQuantity], ["adjusted", 3]);
});

test("the Green card price applies only when a card is linked", async () => {
  const total = async (user: object) => {
    const { shop } = fakeSite({ user });
    const r: any = await shop.updateCart([{ id: 6, quantity: 2 }, { id: 1, quantity: 0 }]);
    const line = r.cart.items.find((i: any) => i.id === 6);
    return [r.cart.total, line.price, line.priceWithGreenCard, line.oldPrice];
  };
  assert.deepEqual(await total({ bonusCards: [{}] }), [25.74, 12.87, undefined, 18.39]);
  assert.deepEqual(await total({ bonusCards: [] }), [36.78, 18.39, 12.87, undefined]);
});

test("nothing is read between the cart snapshot and the PUT", async () => {
  const { shop, seen } = fakeSite();
  await shop.updateCart([{ id: 3, quantity: 1 }]);
  const put = seen.findIndex((s) => s.method === "PUT");
  assert.equal(seen[put - 1]!.path, "carts/");
});

test("an update that changes nothing sends no PUT", async () => {
  const site = fakeSite();
  await site.shop.updateCart([{ id: 404, quantity: 1 }, { id: 1, quantity: 1 }]);
  assert.equal(site.puts(), 0);
});

test("a PUT with a broken answer is reported as unknown, a refused one as an error", async () => {
  for (const answer of [() => new Response("<html>", { status: 504 }), () => json({ errors: "x" }, 500), () => { throw new Error("reset"); }]) {
    const { shop } = fakeSite({ intercept: (r) => (r.startsWith("PUT") ? answer() : undefined) });
    assert.match((await shop.updateCart([{ id: 3, quantity: 1 }]) as any).warning, /Сначала вызови get_cart/);
  }
  const { shop } = fakeSite({ intercept: (r) => (r.startsWith("PUT") ? json({ errors: "BAD" }, 400) : undefined) });
  await assert.rejects(shop.updateCart([{ id: 3, quantity: 1 }]), /BAD/);
});

test("two updates at once keep each other's changes", async () => {
  const { shop, cart } = fakeSite();
  await Promise.all([shop.updateCart([{ id: 2, quantity: 1 }]), shop.updateCart([{ id: 3, quantity: 1 }])]);
  assert.deepEqual(cart().map((l) => l.productId), [1, 99, 2, 3]);
});

test("goods that went out of stock can be reduced, not increased", async () => {
  const start = (request: string, site: any) => {
    if (request === "GET users/me" && site.cart.length === 2) site.cart = [{ productId: 4, quantity: 5 }];
    return undefined;
  };
  const less = fakeSite({ intercept: start });
  assert.equal(((await less.shop.updateCart([{ id: 4, quantity: 2 }])) as any).changes[0].status, "ok");
  assert.deepEqual(less.cart(), [{ productId: 4, quantity: 2 }]);
  const more = fakeSite({ intercept: start });
  assert.equal(((await more.shop.updateCart([{ id: 4, quantity: 9 }])) as any).changes[0].status, "failed");
});

test("the cart of an order being edited is left alone", async () => {
  const site = fakeSite({ cartStatus: "edit" });
  await assert.rejects(site.shop.updateCart([{ id: 3, quantity: 1 }]), /изменение уже оформленного заказа/);
  assert.equal(site.puts(), 0);
});

test("every update warns that the browser may overwrite the cart", async () => {
  assert.match(((await fakeSite().shop.updateCart([{ id: 3, quantity: 1 }])) as any).beforeOpeningSite, /приватном окне/);
});

test("a failed zone lookup is an error, not a quiet switch to another store", async () => {
  const { shop } = fakeSite({ intercept: (r) => (r.startsWith("GET zones") ? json({ errors: "x" }, 500) : undefined) });
  await assert.rejects(shop.search(["хлеб"], { limit: 1, page: 1, sort: "relevance" }));
});

test("a search engine outage is not blamed on Green", async () => {
  const { shop } = fakeSite({ intercept: (r) => { if (r === "GET SEARCH") throw new Error("reset"); return undefined; } });
  await assert.rejects(shop.search(["хлеб"], { limit: 1, page: 1, sort: "relevance" }), /^Error: Поиск товаров Green не отвечает/);
});

test("pickup shows its own store and no home address", async () => {
  const { shop } = fakeSite({ user: { deliveryTypeId: "take_away", pickUpStoreId: 30 } });
  const cart = await shop.cart();
  assert.deepEqual([cart.deliveryType, cart.address], ["самовывоз", undefined]);
  const address: any = await shop.deliveryAddress();
  assert.deepEqual([address.active, address.store.id], [null, 30]);
});

test("choosing an address sends its id and the store of its zone, and hides the intercom code", async () => {
  const { shop, seen } = fakeSite();
  const r = await shop.setDeliveryAddress(7);
  assert.deepEqual(seen.find((s) => s.method === "PATCH")!.body, { deliveryAddressId: 7, deliveryTypeId: "courier", pickUpStoreId: 21 });
  assert.doesNotMatch(JSON.stringify(r), /СЕКРЕТ/);
  const other = fakeSite();
  await assert.rejects(other.shop.setDeliveryAddress(8), /сохранённого адреса нет/);
  assert.ok(!other.seen.some((s) => s.method === "PATCH"));
});

test("goods without a name or price do not break the cart", async () => {
  const { shop } = fakeSite({ intercept: (request, site) => { if (request === "GET users/me") site.cart = [{ productId: 7, quantity: 1 }, { productId: 1, quantity: 1 }]; return undefined; } });
  const cart = await shop.cart();
  assert.deepEqual([cart.items[0]!.id, (cart.items[0] as any).name, cart.total], [7, "Товар 7", 2.5]);
  assert.ok(cart.totalIncomplete);
});

test("a missing or silently skipped replacement keeps the old line", async () => {
  for (const id of [404, 3]) {
    const site = fakeSite({ intercept: (r) => r.startsWith("PUT ") ? json({}) : undefined });
    const result = await site.shop.updateCart([{ id: 1, quantity: 0 }, { id, quantity: 1 }]);
    assert.ok("changes" in result && result.changes[0]?.reason);
    assert.ok(site.seen.filter((r) => r.method === "PUT").every((r) => r.body.products.some((p: any) => p.productId === 1)));
  }
});

test("a swap preserves a concurrent edit to the original", async () => {
  let reads = 0;
  const site = fakeSite({ intercept: (r, state) => {
    if (r === "GET carts/" && ++reads === 2) state.cart[0]!.quantity = 4;
    return undefined;
  } });
  await site.shop.updateCart([{ id: 1, quantity: 0 }, { id: 3, quantity: 1 }]);
  assert.equal(site.cart().find((l) => l.productId === 1)?.quantity, 4);
});
