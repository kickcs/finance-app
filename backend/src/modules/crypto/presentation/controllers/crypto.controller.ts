import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../../../common/decorators/public.decorator';
import { CurrentUser } from '../../../../common';
import { AddCryptoCurrencyDto, SearchCryptoCatalogDto } from '../dto/crypto.dto';
import {
  GetCryptoCurrenciesQuery,
  GetCryptoIconQuery,
  GetPortfolioHistoryQuery,
  GetPortfolioQuery,
  type PortfolioResponse,
  SearchCryptoCatalogQuery,
} from '../../application/queries';
import { AddCryptoCurrencyCommand } from '../../application/commands';
import { CATALOG_ID_PATTERN } from '../../domain/crypto-key';
import type { CryptoImage } from '../../domain/crypto-catalog.provider';
import type { PortfolioValuePoint } from '../../domain/repositories/portfolio-history.repository.interface';

const ICON_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Экран выдачи поиска тянет до 20 иконок разом: запас на несколько таких экранов в минуту. */
const ICON_REQUESTS_PER_MINUTE = 300;

@Controller('crypto')
export class CryptoController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly commandBus: CommandBus,
  ) {}

  /** GET /crypto/catalog/search?q=ton — поиск по каталогу CoinGecko. */
  @Get('catalog/search')
  async search(@Query() dto: SearchCryptoCatalogDto): Promise<unknown> {
    return this.queryBus.execute(new SearchCryptoCatalogQuery(dto.q));
  }

  /** GET /crypto/currencies — справочник выбранных криптовалют с курсом к USD. */
  @Get('currencies')
  async list(): Promise<unknown> {
    return this.queryBus.execute(new GetCryptoCurrenciesQuery());
  }

  /** GET /crypto/portfolio — вся криптовалюта по всем счетам; бесплатно, без PremiumGuard. */
  @Get('portfolio')
  async portfolio(@CurrentUser('sub') userId: string): Promise<PortfolioResponse> {
    return this.queryBus.execute(new GetPortfolioQuery(userId));
  }

  /** GET /crypto/portfolio/history — стоимость портфеля в USD по дням из ежедневных снимков. */
  @Get('portfolio/history')
  async portfolioHistory(@CurrentUser('sub') userId: string): Promise<PortfolioValuePoint[]> {
    return this.queryBus.execute(new GetPortfolioHistoryQuery(userId));
  }

  /** POST /crypto/currencies — выбрать криптовалюту из каталога. */
  @Post('currencies')
  async add(@Body() dto: AddCryptoCurrencyDto): Promise<unknown> {
    return this.commandBus.execute(new AddCryptoCurrencyCommand(dto.id));
  }

  /**
   * GET /crypto/icons/:id. Открыт без токена: `<img>` не шлёт заголовок авторизации, поэтому
   * предел частоты свой, щедрее общего, а походы в источник ограничивает обработчик.
   */
  @Public()
  @Throttle({ default: { limit: ICON_REQUESTS_PER_MINUTE, ttl: 60_000 } })
  @Get('icons/:id')
  async icon(
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    if (!CATALOG_ID_PATTERN.test(id)) throw new BadRequestException('Некорректный id криптовалюты');
    const image = await this.queryBus.execute<GetCryptoIconQuery, CryptoImage>(
      new GetCryptoIconQuery(id),
    );
    // Заголовок на успешном ответе, а не декоратором: иначе ошибки 404/503 тоже кэшировались бы на месяц.
    response.setHeader('Cache-Control', `public, max-age=${ICON_MAX_AGE_SECONDS}, immutable`);
    return new StreamableFile(image.body, { type: image.contentType, length: image.body.length });
  }
}
