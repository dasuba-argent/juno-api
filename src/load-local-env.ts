import { loadEnvFile } from 'node:process';

// Load the optional project file before startup modules read process.env.
try {
  loadEnvFile();
} catch (error) {
  if (
    !(error instanceof Error) ||
    !('code' in error) ||
    error.code !== 'ENOENT'
  ) {
    throw error;
  }
}
