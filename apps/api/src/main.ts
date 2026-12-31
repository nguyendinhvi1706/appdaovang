import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { BookLogger } from './common/error-book';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: new BookLogger() });
  app.disable('x-powered-by');
  app.use((_req: any, res: any, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.enableCors({ origin: process.env.CORS_ORIGIN ?? 'http://localhost:3000' });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks(); // Render gửi SIGTERM khi deploy: kịp lưu số liệu MT5 cuối cùng
  await app.listen(process.env.PORT ?? 3001);

  // Render gói free tắt máy chủ sau 15 phút không có ai gọi, khi đó mất báo lệnh Telegram. Tự gọi địa chỉ công khai
  // của mình mỗi 9 phút để luôn thức, không phụ thuộc lịch của GitHub (lịch đó tự tắt nếu 60 ngày không có commit).
  const self = process.env.RENDER_EXTERNAL_URL;
  if (self) {
    const log = new Logger('GiuThuc');
    setInterval(() => {
      fetch(`${self}/api/health`, { signal: AbortSignal.timeout(20_000) }).catch((e) => log.warn(`Tự gọi lỗi: ${e?.message ?? e}`));
    }, 9 * 60_000).unref();
  }
}
bootstrap();
