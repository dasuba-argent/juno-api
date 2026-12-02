import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { InvokeCommandOutput } from '@aws-sdk/client-lambda';
import { ServiceUnavailableException } from '@nestjs/common';
import { WalletClient } from './wallet-client.js';

function payload(text: string) {
  return Object.assign(Buffer.from(text), { transformToString: () => text });
}

describe('Wallet Lambda connection', () => {
  const arn = 'arn:aws:lambda:us-east-1:123456789012:function:juno-wallet-stg';
  let client: WalletClient;
  const lambda = LambdaClient.prototype as unknown as {
    send(command: InvokeCommand): Promise<InvokeCommandOutput>;
  };

  beforeEach(() => {
    vi.stubEnv('JUNO_WALLET_FUNCTION_ARN', arn);
    vi.stubEnv('JUNO_WALLET_LOCAL_PORT', undefined);
    vi.stubEnv('JUNO_WALLET_LOCAL_TOKEN', undefined);
    client = new WalletClient();
  });

  afterEach(() => {
    client.onModuleDestroy();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('invokes the configured Lambda with the merchant balance operation', async () => {
    const send = vi.spyOn(lambda, 'send').mockResolvedValue({
      $metadata: {},
      StatusCode: 200,
      Payload: payload('{"ok":true,"availableCentavos":847800}'),
    });

    await expect(client.balance('merchant-1')).resolves.toEqual({
      availableCentavos: 847800,
    });
    const [command] = send.mock.calls[0];
    expect(command).toBeInstanceOf(InvokeCommand);
    if (!(command instanceof InvokeCommand)) {
      throw new Error('Expected a Lambda invocation command.');
    }
    expect(command.input.FunctionName).toBe(arn);
    expect(command.input.InvocationType).toBe('RequestResponse');
    expect(
      Buffer.from(command.input.Payload as Uint8Array).toString('utf8'),
    ).toBe('{"operation":"getBalance","merchantId":"merchant-1"}');
  });

  it('returns service unavailable when the Lambda function fails', async () => {
    vi.spyOn(lambda, 'send').mockResolvedValue({
      $metadata: {},
      StatusCode: 200,
      FunctionError: 'Unhandled',
      Payload: payload('{"errorMessage":"internal details"}'),
    });
    await expect(client.balance('merchant-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
