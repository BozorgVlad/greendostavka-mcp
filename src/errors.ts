/** An error whose message is safe and useful to show to the model and the user. */
export class ShopError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** The site did not answer. Whether it applied the request is unknown. */
export class Unreachable extends ShopError {
  constructor(service = "Green доставка") {
    super(`${service} не отвечает. Возможно, нет интернета или сервис временно недоступен.`);
  }
}

export class LoginRequired extends ShopError {
  constructor() {
    super(
      "Нужен вход в Green доставку. Предупреди пользователя, что откроется окно браузера, и вызови инструмент login. " +
        "Не проси прислать токен, номер телефона или код в чат.",
    );
  }
}

export class SiteChanged extends ShopError {
  constructor(detail: string, service = "Green доставка") {
    super(`${service}: неожиданный ответ (${detail}). Возможно, сайт изменился.`);
  }
}
