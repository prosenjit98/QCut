import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { config } from './config';
import { PUBLIC_DIR } from './modules/storage/storage.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({ origin: config.isProd ? config.corsOrigins : true, credentials: true });
  app.useBodyParser('json', { limit: '1mb' });
  app.useStaticAssets(PUBLIC_DIR(), { prefix: '/files/public', maxAge: '7d', index: false });
  app.setGlobalPrefix(config.apiPrefix);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(
    `QCut API on http://localhost:${config.port}/${config.apiPrefix}  (socket /rt, sms=${config.smsProvider}, whatsapp=${config.whatsappProvider}, push=${config.pushProvider}, jobs=${config.jobsEnabled})`,
    'Bootstrap',
  );
}

bootstrap();
