import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import type { ZodType } from 'zod';
import {
  walletBalanceResponse,
  walletHistoryResponse,
} from './merchant-wallet.schemas.js';
import type { WalletHistoryQuery } from './merchant-wallet.schemas.js';

type WalletRequest =
  | { operation: 'getBalance'; merchantId: string }
  | ({
      operation: 'listTransactions';
      merchantId: string;
    } & WalletHistoryQuery);

interface WalletConnection {
  invoke(request: WalletRequest): Promise<unknown>;
  close?(): void;
}

const localTimeoutMs = 4500;
const lambdaTimeoutMs = 17_000;

function configureConnection(): WalletConnection | undefined {
  const {
    JUNO_WALLET_FUNCTION_ARN: functionArn,
    JUNO_WALLET_LOCAL_PORT: localPort,
    JUNO_WALLET_LOCAL_TOKEN: localToken,
  } = process.env;

  if (functionArn !== undefined) {
    if (localPort !== undefined || localToken !== undefined) {
      throw new Error('Choose either the Lambda wallet or the local wallet.');
    }
    const region =
      /^arn:[a-z0-9-]+:lambda:([a-z0-9-]+):\d{12}:function:[a-zA-Z0-9_-]+(?::[a-zA-Z0-9_-]+)?$/.exec(
        functionArn,
      )?.[1];
    if (!region) {
      throw new Error(
        'JUNO_WALLET_FUNCTION_ARN must be a Lambda function ARN.',
      );
    }

    const lambda = new LambdaClient({ region, maxAttempts: 1 });
    return {
      async invoke(request) {
        const result = await lambda.send(
          new InvokeCommand({
            FunctionName: functionArn,
            InvocationType: 'RequestResponse',
            Payload: Buffer.from(JSON.stringify(request)),
          }),
          { abortSignal: AbortSignal.timeout(lambdaTimeoutMs) },
        );
        if (
          result.StatusCode !== 200 ||
          result.FunctionError ||
          !result.Payload?.length
        ) {
          throw new Error('Wallet Lambda invocation failed.');
        }
        return JSON.parse(
          Buffer.from(result.Payload).toString('utf8'),
        ) as unknown;
      },
      close: () => lambda.destroy(),
    };
  }

  if (localPort === undefined && localToken === undefined) {
    return undefined;
  }
  if (
    !['development', 'test', 'staging'].includes(process.env.NODE_ENV ?? '')
  ) {
    throw new Error(
      'The local wallet connection requires a development, test, or staging environment.',
    );
  }
  if (
    !localPort ||
    !/^[1-9]\d{0,4}$/.test(localPort) ||
    Number(localPort) > 65_535 ||
    !localToken ||
    !/^[\x21-\x7e]{32,}$/.test(localToken)
  ) {
    throw new Error(
      'Set a valid JUNO_WALLET_LOCAL_PORT and a private JUNO_WALLET_LOCAL_TOKEN of at least 32 characters.',
    );
  }

  return {
    async invoke(request) {
      const response = await fetch(`http://127.0.0.1:${localPort}/invoke`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${localToken}`,
        },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(localTimeoutMs),
        redirect: 'error',
      });
      if (!response.ok) {
        throw new Error('Local wallet invocation failed.');
      }
      return (await response.json()) as unknown;
    },
  };
}

@Injectable()
export class WalletClient implements OnModuleDestroy {
  private readonly connection = configureConnection();

  onModuleDestroy() {
    this.connection?.close?.();
  }

  async balance(merchantId: string) {
    const { availableCentavos } = await this.invoke(
      { operation: 'getBalance', merchantId },
      walletBalanceResponse,
    );
    return { availableCentavos };
  }

  async transactions(merchantId: string, query: WalletHistoryQuery) {
    const { transactions, nextBeforeId } = await this.invoke(
      { operation: 'listTransactions', merchantId, ...query },
      walletHistoryResponse,
    );
    return { transactions, nextBeforeId };
  }

  private async invoke<T>(
    request: WalletRequest,
    response: ZodType<T>,
  ): Promise<T> {
    if (!this.connection) {
      throw new ServiceUnavailableException(
        'Wallet service is not configured.',
      );
    }
    let result: unknown;
    try {
      result = await this.connection.invoke(request);
    } catch {
      throw new ServiceUnavailableException('Wallet service is unavailable.');
    }
    const parsed = response.safeParse(result);
    if (!parsed.success) {
      throw new BadGatewayException(
        'Wallet service returned an invalid response.',
      );
    }
    return parsed.data;
  }
}
