import './load-local-env.js';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  const port = process.env.PORT ?? 3000;
  const host = process.env.HOST;
  await (host ? app.listen(port, host) : app.listen(port));
}
await bootstrap();
