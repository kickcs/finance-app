import {
  type HttpException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { APIError, BadRequestError } from 'openai';

export function toScanException(error: unknown): HttpException {
  const isProviderFailure = error instanceof APIError && !(error instanceof BadRequestError);
  return isProviderFailure
    ? new ServiceUnavailableException('Receipt recognition is unavailable')
    : new UnprocessableEntityException('Failed to process receipt image');
}
