import { createLogger } from '../lib/logger';

/** Silent logger so test output only shows test results. */
export const testLogger = createLogger({ logLevel: 'silent', nodeEnv: 'test' });
