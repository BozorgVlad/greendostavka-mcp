import { Api, SITE } from "./api.js";
import { LoginRequired, ShopError, SiteChanged, Unreachable } from "./errors.js";

/** The store the site shows to guests. */
const DEFAULT_STORE_ID = 2;
/** The site has no cart page: the cart opens from the header of any page. */
const CART_URL = SITE;
/**
 * The site keeps its own copy of the cart in the browser. If that copy is not
 * empty, opening the site sends it over the cart on the server. We cannot see
 * or clear it, so the user has to know.
 */
const BROWSER_CART =
  "Предупреди пользователя до перехода на сайт: если в его браузере там уже лежит непустая корзина, сайт заменит ею эту. " +
  "Тогда открыть сайт нужно в приватном окне и войти заново. Если корзина уже затёрлась, пользователь сначала очищает её на сайте, " +
  "потом собери её ещё раз, и пусть обновит страницу.";

// Only the fields we use; the site returns many more.
interface RawProduct {
  id: number;
  title: string;
  unit?: string;
  volume?: string;
  weightStep?: number | null;
  limitInOrder?: number | null;
  storeProduct?: {
    price?: number;
    priceWithSale?: number;
    isActive?: boolean;
    bonusCardDiscountPrice?: number | null;
    bonusCardDiscountSale?: number | null;
  } | null;
  filters?: { key?: string }[];
  brand?: { title?: string } | null;
  description?: string;
  energyCost?: string;
  storageConditions?: string;
  manufacturer?: string;
  producingCountry?: string;
}
interface RawAddress {
  id?: number;
  storeId?: number;
  locality?: string;
  street?: string;
  build?: string;
  apartment?: string | null;
  lat?: number;
  lon?: number;
}
interface RawUser {
  deliveryTypeId?: string;
  deliveryAddressId?: number | null;
  deliveryAddress?: RawAddress | null;
  pickUpStoreId?: number | null;
  bonusCards?: unknown[];
}
interface CartLine { productId: number; quantity: number }
interface RawCart { id: number; status?: string; cartProducts?: CartLine[] }
interface RawStore { id: number; name?: string; additionalAddressInfo?: string; workingTime?: string }
interface RawOrder {
  id: number;
  isOffline?: boolean;
  status?: string;
  deliveryTypeId?: string;
  resultSum?: number;
  submitDateTime?: string;
  shortProducts?: (RawProduct & { orderDetail?: { quantity?: number } })[];
}

/**
 * The search engine behind the site's search box. The key is public: every
 * visitor's browser sends it. The site's own `products/search/` is a leftover
 * that matches most of the catalog and fails on some phrases.
 */
const SEARCH_URL = "https://sort.diginetica.net/search";
const SEARCH_KEY = "K0Q7133853";
const SORTS = { relevance: "DEFAULT", cheap: "PRICE_ASC", expensive: "PRICE_DESC" };
export type Sort = keyof typeof SORTS;
export const SORT_NAMES = Object.keys(SORTS) as [Sort, ...Sort[]];
export interface SearchOptions { limit: number; page: number; sort: Sort }
export interface CartChange { id: number; quantity: number }

const money = (kopecks: number | null | undefined) => (typeof kopecks === "number" ? Math.round(kopecks) / 100 : undefined);
const round2 = (n: number) => Math.round(n * 100) / 100;
const productUrl = (id: number) => `${SITE}/product/${id}/`;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Long texts only waste the model's context. */
const text = (s: string | undefined | null, max = 1_500) => {
  const t = s?.trim();
  return t ? (t.length > max ? `${t.slice(0, max)}…` : t) : undefined;
};

/** A missing list means the site changed. Never show it as "nothing found". */
function list<T>(value: T[] | undefined, name: string): T[] {
  if (!Array.isArray(value)) throw new SiteChanged(`нет поля ${name}`);
  return value;
}

const minskDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Minsk" });
const day = (iso: string | undefined) => {
  const date = new Date(iso ?? NaN);
  return Number.isNaN(date.getTime()) ? undefined : minskDay.format(date);
};

/** By weight, one unit of quantity is one pack of about `weightStep` grams. */
const packKg = (p: RawProduct) => (p.unit === "weight" && p.weightStep ? p.weightStep / 1000 : undefined);

/** The site gives this limit in grams for goods sold by weight; ours is in packs, like `quantity`. */
const maxQuantity = (p: RawProduct) =>
  p.limitInOrder == null ? undefined : p.unit === "weight" && p.weightStep ? Math.floor(p.limitInOrder / p.weightStep) : p.limitInOrder;

const nameOf = (p: RawProduct) => p.title?.trim() || `Товар ${p.id}`;

/** Price with the Green card, for goods that have one. The site checks the same two marks. */
const cardPrice = (p: RawProduct) =>
  p.storeProduct?.bonusCardDiscountSale && p.filters?.some((f) => f.key === "discount") ? money(p.storeProduct.bonusCardDiscountPrice) : undefined;

/** What this user pays: the card price applies by itself when a card is linked to the account. */
const priceFor = (p: RawProduct, user: RawUser | undefined) =>
  (user?.bonusCards?.length ? cardPrice(p) : undefined) ?? money(p.storeProduct?.priceWithSale ?? p.storeProduct?.price);

function brief(p: RawProduct, user: RawUser | undefined) {
  const price = priceFor(p, user);
  const full = money(p.storeProduct?.price);
  const withCard = cardPrice(p);
  const pack = packKg(p);
  return {
    id: p.id,
    name: nameOf(p),
    brand: p.brand?.title || undefined,
    price,
    priceUnit: p.unit === "weight" ? "кг" : "шт",
    oldPrice: full && price && full > price ? full : undefined,
    priceWithGreenCard: withCard !== price ? withCard : undefined,
    packKg: pack,
    packPrice: pack && price !== undefined ? round2(price * pack) : undefined,
    size: text(p.volume, 100),
    available: Boolean(p.storeProduct?.isActive),
    maxQuantity: maxQuantity(p),
    url: productUrl(p.id),
  };
}

/** Price of `quantity` units: pieces, or packs for goods sold by weight. Unknown rather than wrong. */
function lineTotal(p: RawProduct, quantity: number, user: RawUser | undefined) {
  const price = priceFor(p, user);
  const size = p.unit === "weight" ? packKg(p) : 1;
  return price === undefined || size === undefined ? undefined : round2(price * size * quantity);
}

const addressText = (a: RawAddress) =>
  [a.locality, a.street, a.build, a.apartment && `кв. ${a.apartment}`].filter(Boolean).join(", ");

/** No entrance or intercom code: no tool needs them. */
const addressView = (a: RawAddress) => ({ id: a.id, address: addressText(a) });

const isPickup = (user: RawUser | undefined) => user?.deliveryTypeId === "take_away";
const deliveryType = (user: RawUser) => (isPickup(user) ? "самовывоз" : user.deliveryTypeId === "express" ? "экспресс" : "курьер");

interface Context { user?: RawUser; storeId: number; zone?: string }

const NO_ADDRESS =
  "В аккаунте Green не выбран адрес доставки. Если в get_delivery_address есть сохранённые адреса, спроси пользователя, какой выбрать, " +
  "и вызови set_delivery_address. Иначе попроси пользователя указать адрес на сайте green-dostavka.by. Потом повтори запрос.";

const hasAddress = (user: RawUser | undefined) => Boolean(isPickup(user) ? user?.pickUpStoreId : user?.deliveryAddress);

export class Green {
  #cartQueue: Promise<unknown> = Promise.resolve();
  #stores: Promise<RawStore[]> | undefined;

  constructor(private readonly api = new Api()) {}

  async signedIn(): Promise<boolean> {
    try {
      await this.api.call("GET", "users/me");
      return true;
    } catch (e) {
      if (e instanceof LoginRequired) return false;
      throw e;
    }
  }

  async search(queries: string[], { limit, page, sort }: SearchOptions, signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    const results = [];
    let failure: unknown;
    for (const query of queries) {
      try {
        // After a network failure the rest would only wait for more timeouts.
        if (failure instanceof Unreachable) throw failure;
        const r = await this.api.call<{ totalHits?: number; products?: { id: string }[] }>("GET", SEARCH_URL, {
          query: {
            st: query, apiKey: SEARCH_KEY, strategy: "advanced_xname,zero_queries", regionId: ctx.storeId,
            size: limit, offset: (page - 1) * limit, sort: SORTS[sort],
            fullData: true, withCorrection: true, withFacets: false, showUnavailable: false, withSku: false,
          },
          guest: true,
          signal,
        });
        // Only the order comes from the engine: it answers for unknown stores too, so prices and stock are asked from Green.
        const ids = list(r.products, "products").map((p) => Number(p.id));
        const found = await this.#products(ids, ctx.storeId, signal);
        const products = ids.flatMap((id) => found.find((p) => p.id === id) ?? []);
        results.push({ query, total: r.totalHits, page, notInStore: ids.length - products.length || undefined, products: products.map((p) => brief(p, ctx.user)) });
      } catch (e) {
        if (!(e instanceof ShopError)) throw e;
        failure = e;
        results.push({ query, error: e.message });
      }
    }
    if (failure && results.every((r) => "error" in r)) throw failure;
    return { ...(await this.#where(ctx)), results };
  }

  /** Unknown ids and goods the store does not carry are missing from the answer. */
  async #products(ids: number[], storeId: number, signal?: AbortSignal): Promise<RawProduct[]> {
    if (!ids.length) return [];
    const r = await this.api.call<{ items?: RawProduct[] }>("GET", "products", { query: { ids, storeId, limit: ids.length }, guest: true, signal });
    return list(r.items, "items");
  }

  async product(id: number, signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    const p = await this.api.call<RawProduct>("GET", `products/${id}`, { query: { storeId: ctx.storeId }, guest: true, signal });
    if (typeof p?.title !== "string") throw new SiteChanged("нет поля title");
    return {
      ...brief(p, ctx.user),
      description: text(p.description),
      nutrition: text(p.energyCost, 600),
      storage: text(p.storageConditions, 600),
      manufacturer: text(p.manufacturer, 300),
      country: text(p.producingCountry, 100),
      ...(await this.#where(ctx)),
    };
  }

  /** Products only: the address, phone and receiver in the raw order are never returned. */
  async orders(last: number, signal?: AbortSignal) {
    const r = await this.api.call<{ items?: RawOrder[] }>("GET", "orders", { query: { limit: last, skip: 0 }, signal });
    return list(r.items, "items").map((o) => ({
      id: o.id,
      date: day(o.submitDateTime),
      kind: o.isOffline ? "покупка в магазине по карте" : o.deliveryTypeId === "take_away" ? "самовывоз" : "доставка",
      // A cancelled order is not a purchase.
      status: o.status,
      // Without delivery and bonuses. In-store purchases come without prices.
      goodsTotal: o.isOffline ? undefined : money(o.resultSum),
      products: list(o.shortProducts, "shortProducts").map((p) => ({
        id: p.id,
        name: nameOf(p),
        quantity: p.orderDetail?.quantity,
        unit: p.unit === "weight" ? `фасовка ~${packKg(p) ?? "?"} кг` : "шт",
      })),
    }));
  }

  async cart(signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    if (!ctx.user) throw new LoginRequired();
    return this.#cartView(await this.#rawCart(signal), ctx, signal);
  }

  /**
   * `quantity` is the final amount in the cart, 0 removes the product.
   * Whole updates run one after another, otherwise their reports would mix.
   */
  updateCart(changes: CartChange[], signal?: AbortSignal) {
    return this.#inTurn(() => this.#updateCart(changes, signal));
  }

  #inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.#cartQueue.then(work);
    this.#cartQueue = run.catch(() => {});
    return run;
  }

  async #updateCart(changes: CartChange[], signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    if (!ctx.user) throw new LoginRequired();
    if (!hasAddress(ctx.user)) throw new ShopError(NO_ADDRESS);

    // The site accepts any id and any quantity, so check them here.
    const wanted = changes.filter((c) => c.quantity > 0).map((c) => c.id);
    const found = await this.#products(wanted, ctx.storeId, signal);
    // Nothing may come between this read and the PUT: it overwrites whatever was added meanwhile.
    const before = await this.#rawCart(signal);
    if (before.status === "edit") {
      throw new ShopError("На сайте открыто изменение уже оформленного заказа. Попроси пользователя закончить или отменить его, потом повтори.");
    }
    const quantityIn = (cart: { lines: CartLine[] }, id: number) => cart.lines.find((l) => l.productId === id)?.quantity ?? 0;
    const reasons = new Map<number, string>();
    const next = new Map(before.lines.map((l) => [l.productId, l.quantity]));
    for (const { id, quantity } of changes) {
      const p = found.find((x) => x.id === id);
      if (quantity === 0) continue;
      if (!p?.storeProduct?.isActive) {
        reasons.set(id, "товара нет в этом магазине");
        // Taking some of it out is still fine.
        if (quantity < quantityIn(before, id)) next.set(id, quantity);
      } else {
        const max = maxQuantity(p) ?? Infinity;
        if (quantity > max) reasons.set(id, `в один заказ можно не больше ${max}`);
        if (Math.min(quantity, max) > 0) next.set(id, Math.min(quantity, max));
      }
    }
    const removals = changes.filter((c) => !c.quantity && next.has(c.id));
    const changed = next.size !== before.lines.length || before.lines.some((l) => next.get(l.productId) !== l.quantity);

    const unknown = (e: unknown) => ({
      warning: `Корзина могла измениться, но проверить это не удалось. Сначала вызови get_cart и только потом решай, повторять ли. Причина: ${message(e)}`,
      cartUrl: CART_URL,
    });
    // The site replaces the whole cart with this list, so it carries every line.
    try {
      if (changed) {
        await this.api.call("PUT", `carts/${before.id}/products`, {
          body: { products: [...next].map(([productId, quantity]) => ({ productId, quantity })) },
          signal,
        });
      }
      if (removals.length) {
        // Keep concurrent additions and check the actual quantities before deleting.
        const current = changed ? await this.#rawCart(signal) : before;
        const edited = removals.some(({ id }) => quantityIn(current, id) !== quantityIn(before, id));
        if (edited || current.id !== before.id || current.status === "edit" ||
            changes.some((c) => c.quantity && (reasons.has(c.id) || quantityIn(current, c.id) !== c.quantity))) {
          for (const { id } of removals) reasons.set(id, "Сохранён: замена не подтверждена или корзина изменилась.");
        } else {
          const products = current.lines.filter((l) => !removals.some((c) => c.id === l.productId))
            .map(({ productId, quantity }) => ({ productId, quantity }));
          await this.api.call("PUT", `carts/${current.id}/products`, { body: { products }, signal });
        }
      }
    } catch (e) {
      // No answer, or a broken one: the cart may have changed all the same.
      if (e instanceof Unreachable || e instanceof SiteChanged || (e instanceof ShopError && (e.status ?? 0) >= 500)) return unknown(e);
      throw e;
    }

    let after: Awaited<ReturnType<typeof this.cart>>;
    let lines: CartLine[];
    try {
      const raw = await this.#rawCart(signal);
      lines = raw.lines;
      after = await this.#cartView(raw, ctx, signal);
    } catch (e) {
      return unknown(e);
    }
    return {
      changes: changes.map(({ id, quantity }) => {
        const inCart = quantityIn({ lines }, id);
        const status = inCart === quantity ? "ok" : inCart === quantityIn(before, id) ? "failed" : "adjusted";
        return { id, requested: quantity, wasInCart: quantityIn(before, id), inCart, status, reason: reasons.get(id) ?? (status === "ok" ? undefined : "сайт не применил изменение") };
      }),
      cart: after,
      beforeOpeningSite: BROWSER_CART,
    };
  }

  async deliveryAddress(signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    if (!ctx.user) throw new LoginRequired();
    const saved = list(await this.api.call<RawAddress[]>("GET", "users/me/delivery-addresses", { signal }), "addresses");
    const { user } = ctx;
    return {
      deliveryType: deliveryType(user),
      active: user.deliveryAddress && !isPickup(user) ? addressView({ ...user.deliveryAddress, id: user.deliveryAddressId ?? undefined }) : null,
      saved: saved.map(addressView),
      ...(await this.#where(ctx)),
    };
  }

  /** Only addresses the user saved on the site: new ones are entered there by the user. */
  setDeliveryAddress(savedId: number, signal?: AbortSignal) {
    // In turn with cart updates: they check goods against the store of the address.
    return this.#inTurn(() => this.#setDeliveryAddress(savedId, signal));
  }

  async #setDeliveryAddress(savedId: number, signal?: AbortSignal) {
    const ctx = await this.#context(signal);
    if (!ctx.user) throw new LoginRequired();
    const saved = list(await this.api.call<RawAddress[]>("GET", "users/me/delivery-addresses", { signal }), "addresses");
    const address = saved.find((a) => a.id === savedId);
    if (!address) throw new ShopError("Такого сохранённого адреса нет. Возьми id из get_delivery_address.");
    // Pickup becomes delivery, as on the site when an address is picked.
    const deliveryTypeId = ctx.user.deliveryTypeId === "express" ? "express" : "courier";
    const { storeId } = await this.#zone(address, signal);
    await this.api.call("PATCH", "users/me", { body: { deliveryAddressId: address.id, deliveryTypeId, pickUpStoreId: storeId }, signal });
    try {
      return await this.deliveryAddress(signal);
    } catch (e) {
      return { warning: `Адрес, скорее всего, уже выбран, но проверить это не удалось. Вызови get_delivery_address. Причина: ${message(e)}` };
    }
  }

  /**
   * The store whose prices and stock apply. For delivery the site takes it from
   * the zone around the address, not from the store saved with the address:
   * zones change, saved addresses keep the old store.
   */
  async #context(signal?: AbortSignal): Promise<Context> {
    let user: RawUser | undefined;
    try {
      user = await this.api.call<RawUser>("GET", "users/me", { signal });
    } catch (e) {
      if (!(e instanceof LoginRequired)) throw e;
    }
    if (isPickup(user)) return { user, storeId: user?.pickUpStoreId ?? DEFAULT_STORE_ID };
    if (!user?.deliveryAddress) return { user, storeId: DEFAULT_STORE_ID };
    return { user, ...(await this.#zone(user.deliveryAddress, signal)) };
  }

  async #zone(a: RawAddress, signal?: AbortSignal) {
    let zone: { storeId?: number; name?: string } | undefined;
    if (typeof a.lat === "number" && typeof a.lon === "number") {
      try {
        zone = await this.api.call("GET", `zones/by-geo/${a.lat}/${a.lon}`, { guest: true, signal });
      } catch (e) {
        // No zone: the site keeps the saved store too. Any other failure must not pass for that.
        if (!(e instanceof ShopError && e.status === 404)) throw e;
      }
    }
    return { storeId: zone?.storeId ?? a.storeId ?? DEFAULT_STORE_ID, zone: zone?.name };
  }

  /** Which store the prices come from, and why, so the model can tell the user. */
  async #where({ user, storeId, zone }: Context) {
    let store: RawStore | undefined;
    try {
      this.#stores ??= this.api.call<RawStore[]>("GET", "stores", { guest: true });
      store = (await this.#stores).find((s) => s.id === storeId);
    } catch {
      this.#stores = undefined;
    }
    const note = !user
      ? "Вход не выполнен: цены и наличие магазина по умолчанию. Для корзины нужен login, затем адрес доставки."
      : !hasAddress(user)
        ? `Адрес доставки не указан: цены и наличие магазина по умолчанию. ${NO_ADDRESS}`
        : undefined;
    return { store: { id: storeId, name: store?.name, address: store?.additionalAddressInfo, deliveryZone: zone }, note };
  }

  async #rawCart(signal?: AbortSignal) {
    const cart = await this.api.call<RawCart>("GET", "carts/", { signal });
    return { id: cart.id, status: cart.status, lines: list(cart.cartProducts, "cartProducts") };
  }

  async #cartView({ id: cartId, lines }: { id: number; lines: CartLine[] }, ctx: Context, signal?: AbortSignal) {
    const products = lines.length
      ? list(await this.api.call<RawProduct[]>("GET", `carts/${cartId}/products`, { query: { storeId: ctx.storeId }, signal }), "products")
      : [];
    const items = lines.map(({ productId, quantity }) => {
      const p = products.find((x) => x.id === productId);
      if (!p) return { id: productId, quantity, available: false, note: "товара нет в этом магазине" };
      return { ...brief(p, ctx.user), quantity, sum: lineTotal(p, quantity, ctx.user) };
    });
    const sums = items.filter((i) => i.available).map((i) => ("sum" in i ? i.sum : undefined));
    return {
      items,
      // Goods by weight are weighed at the store, so the final sum may differ a little.
      total: round2(sums.reduce<number>((s, x) => s + (x ?? 0), 0)),
      totalIncomplete: sums.includes(undefined) ? "цена части товаров неизвестна, в total их нет" : undefined,
      currency: "BYN",
      deliveryType: ctx.user && deliveryType(ctx.user),
      address: ctx.user?.deliveryAddress && !isPickup(ctx.user) ? addressText(ctx.user.deliveryAddress) : undefined,
      cartUrl: CART_URL,
      note: hasAddress(ctx.user) ? undefined : NO_ADDRESS,
    };
  }
}
