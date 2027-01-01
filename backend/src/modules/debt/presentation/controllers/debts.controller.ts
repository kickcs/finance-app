import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { CurrentUser } from '../../../../common';
import {
  CloseAllDebtsDto,
  PreviewCloseAllDto,
  CreateDebtDto,
  IssueDebtDto,
  SplitExpenseDto,
  ChangeSplitDto,
  UpdateDebtDto,
  GetDebtsPaginatedDto,
  OffsetDebtsDto,
  PayDebtDto,
} from '../dto';
import {
  CloseAllDebtsCommand,
  CreateDebtCommand,
  IssueDebtCommand,
  SplitExpenseCommand,
  ChangeSplitCommand,
  UpdateDebtCommand,
  DeleteDebtCommand,
  ReopenDebtCommand,
  OffsetDebtsCommand,
  PayDebtCommand,
  ReverseSettlementCommand,
} from '../../application/commands';
import {
  GetDebtsQuery,
  GetDebtByIdQuery,
  GetDebtsPaginatedQuery,
  PreviewCloseAllQuery,
} from '../../application/queries';

@Controller('debts')
export class DebtsController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
  ) {}

  @Get()
  async findAll(
    @CurrentUser('sub') userId: string,
    @Query('status') status?: 'active' | 'closed',
  ): Promise<unknown> {
    return this.queryBus.execute(new GetDebtsQuery(userId, status));
  }

  @Get('paginated')
  async getPaginated(
    @CurrentUser('sub') userId: string,
    @Query() dto: GetDebtsPaginatedDto,
  ): Promise<unknown> {
    return this.queryBus.execute(
      new GetDebtsPaginatedQuery(
        userId,
        dto.pageSize,
        dto.cursorPersonName,
        dto.cursorDebtType,
        dto.cursorCreatedAt,
        dto.status,
        dto.currency,
        dto.personName,
      ),
    );
  }

  // Объявлен до `:id`, иначе Nest примет "offset" за идентификатор долга.
  @Post('offset')
  async offset(@CurrentUser('sub') userId: string, @Body() dto: OffsetDebtsDto): Promise<unknown> {
    return this.commandBus.execute(
      new OffsetDebtsCommand(userId, dto.personName, dto.currency, dto.id),
    );
  }

  // Оба объявлены до `:id`, иначе Nest примет "close-all" за идентификатор долга.
  @Post('close-all')
  async closeAll(
    @CurrentUser('sub') userId: string,
    @Body() dto: CloseAllDebtsDto,
  ): Promise<unknown> {
    return this.commandBus.execute(
      new CloseAllDebtsCommand(userId, {
        id: dto.id,
        debtIds: dto.debtIds,
        accountId: dto.accountId,
        date: dto.date ? new Date(dto.date) : new Date(),
        paymentAmount: dto.paymentAmount,
        forgiveRemainder: dto.forgiveRemainder ?? false,
        excessCategoryId: dto.excessCategoryId,
        work: dto.settleWithWork
          ? { note: dto.workNote, categoryId: dto.workCategoryId }
          : undefined,
      }),
    );
  }

  @Post('close-all/preview')
  @HttpCode(HttpStatus.OK)
  async previewCloseAll(
    @CurrentUser('sub') userId: string,
    @Body() dto: PreviewCloseAllDto,
  ): Promise<unknown> {
    return this.queryBus.execute(
      new PreviewCloseAllQuery(
        userId,
        dto.debtIds,
        dto.paymentAmount,
        dto.forgiveRemainder ?? false,
        dto.settleWithWork ?? false,
      ),
    );
  }

  /** «Отменить» в тосте после платежа: снимает весь расчёт, сколько бы долгов он ни задел. */
  @Post('settlements/:settlementId/reverse')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reverseSettlement(
    @CurrentUser('sub') userId: string,
    @Param('settlementId', ParseUUIDPipe) settlementId: string,
  ): Promise<void> {
    await this.commandBus.execute(new ReverseSettlementCommand(settlementId, userId));
  }

  /** Долг вместе с операцией и комиссией; id придумывает клиент, повтор с ним ничего не пишет. */
  @Post('issue')
  async issue(@CurrentUser('sub') userId: string, @Body() dto: IssueDebtDto): Promise<unknown> {
    return this.commandBus.execute(
      new IssueDebtCommand(userId, {
        id: dto.id,
        transactionId: dto.transactionId ?? undefined,
        debtType: dto.debtType,
        personName: dto.personName,
        amount: dto.amount,
        currency: dto.currency,
        accountId: dto.accountId ?? undefined,
        date: new Date(dto.date),
        name: dto.name ?? undefined,
        description: dto.description ?? undefined,
        isPrivate: dto.isPrivate ?? undefined,
        nextPaymentDate: dto.nextPaymentDate ? new Date(dto.nextPaymentDate) : undefined,
        feeAmount: dto.feeAmount ?? 0,
      }),
    );
  }

  @Post('split')
  async split(@CurrentUser('sub') userId: string, @Body() dto: SplitExpenseDto): Promise<unknown> {
    const { transaction, participants } = dto;
    return this.commandBus.execute(
      new SplitExpenseCommand(
        userId,
        {
          ...transaction,
          date: new Date(transaction.date),
          description: transaction.description ?? undefined,
          secondPart: transaction.secondPart ?? undefined,
        },
        participants.map((participant) => ({
          ...participant,
          name: participant.name ?? undefined,
        })),
      ),
    );
  }

  // Объявлен до `:id`, иначе Nest примет "split" за идентификатор долга.
  @Patch('split/:transactionId')
  async changeSplit(
    @CurrentUser('sub') userId: string,
    @Param('transactionId', ParseUUIDPipe) transactionId: string,
    @Body() dto: ChangeSplitDto,
  ): Promise<unknown> {
    const { transaction } = dto;
    return this.commandBus.execute(
      new ChangeSplitCommand(
        userId,
        transactionId,
        transaction && {
          ...transaction,
          date: transaction.date ? new Date(transaction.date) : undefined,
        },
        (dto.add ?? []).map((added) => ({ ...added, name: added.name ?? undefined })),
        dto.update ?? [],
        dto.remove ?? [],
      ),
    );
  }

  @Get(':id')
  async findOne(@CurrentUser('sub') userId: string, @Param('id') id: string): Promise<unknown> {
    return this.queryBus.execute(new GetDebtByIdQuery(id, userId));
  }

  @Post()
  async create(@CurrentUser('sub') userId: string, @Body() dto: CreateDebtDto): Promise<unknown> {
    return this.commandBus.execute(
      new CreateDebtCommand(
        userId,
        dto.name,
        dto.totalAmount,
        dto.remainingAmount,
        dto.debtType,
        dto.currency,
        dto.personName,
        dto.accountId,
        dto.monthlyPayment,
        dto.nextPaymentDate ? new Date(dto.nextPaymentDate) : undefined,
        dto.transactionId,
        dto.sourceTransactionId,
        dto.createdAt ? new Date(dto.createdAt) : undefined,
        dto.description,
        dto.isPrivate,
        dto.feeAmount,
      ),
    );
  }

  @Patch(':id')
  async update(
    @CurrentUser('sub') userId: string,
    @Param('id') id: string,
    @Body() { withinExpense, ...dto }: UpdateDebtDto,
  ): Promise<unknown> {
    return this.commandBus.execute(
      new UpdateDebtCommand(
        id,
        userId,
        {
          ...dto,
          nextPaymentDate:
            dto.nextPaymentDate !== undefined
              ? dto.nextPaymentDate
                ? new Date(dto.nextPaymentDate)
                : null
              : undefined,
          createdAt: dto.createdAt ? new Date(dto.createdAt) : undefined,
        },
        withinExpense,
      ),
    );
  }

  @Post(':id/payments')
  async pay(
    @CurrentUser('sub') userId: string,
    @Param('id') id: string,
    @Body() dto: PayDebtDto,
  ): Promise<unknown> {
    return this.commandBus.execute(
      new PayDebtCommand(
        userId,
        id,
        dto.amount,
        dto.accountId,
        dto.date ? new Date(dto.date) : new Date(),
        dto.forgiveRemainder ?? false,
        dto.excessCategoryId,
        dto.settleWithWork ?? false,
        dto.workNote,
        dto.workCategoryId,
        dto.id,
      ),
    );
  }

  @Post(':id/reopen')
  async reopen(@CurrentUser('sub') userId: string, @Param('id') id: string): Promise<unknown> {
    return this.commandBus.execute(new ReopenDebtCommand(id, userId));
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser('sub') userId: string, @Param('id') id: string) {
    await this.commandBus.execute(new DeleteDebtCommand(id, userId));
  }
}
