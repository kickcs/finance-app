import { ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { APIConnectionError, APIError } from 'openai';
import { toScanException } from './scan-exception';

const providerError = (status: number) =>
  APIError.generate(status, { message: 'provider says no' }, undefined, new Headers());

describe('toScanException', () => {
  it.each([401, 403, 404, 429, 500, 503])(
    'reports an unavailable service when the provider answers %i',
    (status) => {
      expect(toScanException(providerError(status))).toBeInstanceOf(ServiceUnavailableException);
    },
  );

  it('reports an unavailable service when the provider is unreachable', () => {
    const error = new APIConnectionError({ message: 'Connection error.' });
    expect(toScanException(error)).toBeInstanceOf(ServiceUnavailableException);
  });

  it('blames the image when the provider rejects it', () => {
    expect(toScanException(providerError(400))).toBeInstanceOf(UnprocessableEntityException);
  });

  it('blames the image when the answer cannot be parsed', () => {
    expect(toScanException(new SyntaxError('Unexpected end of JSON input'))).toBeInstanceOf(
      UnprocessableEntityException,
    );
  });
});
