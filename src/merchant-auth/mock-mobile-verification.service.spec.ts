import { MockMobileVerificationService } from './mock-mobile-verification.service.js';

describe('Mock mobile verification configuration', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('rejects mock configuration in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', '481026');
    expect(() => new MockMobileVerificationService()).toThrow(
      'Mock mobile verification is available only in development, test, or staging.',
    );
  });

  it('rejects a configuration that enables both identity sources', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('JUNO_MERCHANT_MOCK_CODE', '481026');
    vi.stubEnv('JUNO_MERCHANT_ISSUER', 'https://merchant-idp.example');
    expect(() => new MockMobileVerificationService()).toThrow(
      'Choose either mock mobile verification or an identity provider.',
    );
  });
});
