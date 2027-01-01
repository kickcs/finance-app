import { Test, type TestingModule } from '@nestjs/testing';
import { CreateAccountHandler } from './create-account.handler';
import { CreateAccountCommand } from './create-account.command';
import { ACCOUNT_REPOSITORY } from '../../../domain/repositories/account.repository.interface';
import { TRANSACTION_REPOSITORY } from '../../../domain/repositories/transaction.repository.interface';
import { DataSource } from 'typeorm';
import { PostingService } from '../../posting';
import { UsdValuationService } from '../../../../crypto/application/services/usd-valuation.service';
import { EXCHANGE_RATE_CACHE } from '../../../../exchange/application/services/exchange-rate-cache.service';

describe('CreateAccountHandler', () => {
  let handler: CreateAccountHandler;
  const mockAccountRepository = {
    findById: jest.fn(),
    findByUserId: jest.fn(),
    findByIdWithBalances: jest.fn(),
    findAllWithBalances: jest.fn(),
    save: jest.fn(),
    delete: jest.fn(),
    findOwner: jest.fn(),
    updateOrder: jest.fn(),
  };
  const saveMany = jest.fn();
  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateAccountHandler,
        { provide: ACCOUNT_REPOSITORY, useValue: mockAccountRepository },
        { provide: TRANSACTION_REPOSITORY, useValue: { saveMany, deleteMany: jest.fn() } },
        {
          provide: DataSource,
          useValue: { transaction: (work: (manager: object) => Promise<unknown>) => work({}) },
        },
        PostingService,
        UsdValuationService,
        { provide: EXCHANGE_RATE_CACHE, useValue: { resolve: () => null } },
      ],
    }).compile();

    handler = module.get<CreateAccountHandler>(CreateAccountHandler);
    jest.clearAllMocks();
  });

  it('should create a basic account and return response', async () => {
    mockAccountRepository.save.mockImplementation((account) => Promise.resolve(account));

    const command = new CreateAccountCommand(
      'user-1',
      'My Wallet',
      'wallet',
      '#FF0000',
      'basic',
      0,
      [{ currency: 'USD', balance: 1000 }],
    );

    const result = await handler.execute(command);

    expect(result.userId).toBe('user-1');
    expect(result.name).toBe('My Wallet');
    expect(result.icon).toBe('wallet');
    expect(result.color).toBe('#FF0000');
    expect(result.type).toBe('basic');
    expect(result.balances).toHaveLength(1);
    expect(result.balances[0].currency).toBe('USD');
    expect(result.balances[0].balance).toBe(1000);
    expect(mockAccountRepository.save).toHaveBeenCalledTimes(1);
  });

  it('should create account with multiple balances', async () => {
    mockAccountRepository.save.mockImplementation((account) => Promise.resolve(account));

    const command = new CreateAccountCommand('user-1', 'Multi', 'bank', '#000', 'basic', 0, [
      { currency: 'USD', balance: 1000 },
      { currency: 'EUR', balance: 500 },
    ]);

    const result = await handler.execute(command);

    expect(result.balances).toHaveLength(2);
    expect(result.balances.map((b) => b.currency)).toContain('USD');
    expect(result.balances.map((b) => b.currency)).toContain('EUR');
  });

  it('криптовалюта зачисляется один раз — начальной позицией, валюта задаётся сразу', async () => {
    const command = new CreateAccountCommand('user-1', 'Cold', 'wallet', '#000', 'basic', 0, [
      { currency: 'CRYPTO:BITCOIN', balance: 0.123456784 },
      { currency: 'USD', balance: 50 },
      { currency: 'CRYPTO:DUST', balance: 1e-10 },
    ]);

    const result = await handler.execute(command);

    expect(result.balances.map((b) => [b.currency, b.balance])).toEqual([
      ['CRYPTO:BITCOIN', 0.12345678],
      ['USD', 50],
      ['CRYPTO:DUST', 0],
    ]);
    expect(saveMany).toHaveBeenCalledTimes(1);
    expect(saveMany).toHaveBeenCalledWith(
      [expect.objectContaining({ currency: 'CRYPTO:BITCOIN', amountValue: 0.12345678 })],
      expect.anything(),
    );
  });

  it('should create account with no initial balances', async () => {
    mockAccountRepository.save.mockImplementation((account) => Promise.resolve(account));

    const command = new CreateAccountCommand('user-1', 'Empty', 'wallet', '#000');

    const result = await handler.execute(command);

    expect(result.balances).toHaveLength(0);
  });

  it('should create account with type-specific fields', async () => {
    mockAccountRepository.save.mockImplementation((account) => Promise.resolve(account));

    const command = new CreateAccountCommand(
      'user-1',
      'Credit Card',
      'card',
      '#000',
      'credit_card',
      0,
      [],
      { creditLimit: 5000, gracePeriodDays: 30, billingDay: 15 },
    );

    const result = await handler.execute(command);

    expect(result.type).toBe('credit_card');
    expect(result.creditLimit).toBe(5000);
    expect(result.gracePeriodDays).toBe(30);
    expect(result.billingDay).toBe(15);
  });
});
