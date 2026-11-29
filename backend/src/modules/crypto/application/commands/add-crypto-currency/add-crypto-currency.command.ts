/** Выбор криптовалюты из каталога: она попадает в справочник и получает курс. */
export class AddCryptoCurrencyCommand {
  constructor(public readonly catalogId: string) {}
}
