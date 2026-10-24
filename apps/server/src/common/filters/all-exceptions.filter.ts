import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { buildError } from '../dto/api-response.dto';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response: {
      status: (code: number) => { json: (body: unknown) => void };
    } = ctx.getResponse();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null && 'message' in res) {
        const msg = (res as { message?: unknown }).message;
        if (typeof msg === 'string') {
          message = msg;
        } else if (Array.isArray(msg) && msg.length > 0) {
          // ValidationPipe trả về mảng các lỗi — lấy lỗi đầu tiên
          message = typeof msg[0] === 'string' ? msg[0] : JSON.stringify(msg[0]);
        }
      }
    } else {
      // Unexpected errors (DB, driver, bugs) may carry SQL, paths or data: log them, never return them
      const request = ctx.getRequest<{ method?: string; originalUrl?: string; url?: string } | undefined>();
      const where = request ? `${request.method ?? ''} ${request.originalUrl ?? request.url ?? ''}`.trim() : '';
      if (exception instanceof Error) {
        this.logger.error(`Unhandled error${where ? ` on ${where}` : ''}: ${exception.message}`, exception.stack);
      } else {
        this.logger.error(`Unhandled non-error exception${where ? ` on ${where}` : ''}: ${String(exception)}`);
      }
    }

    response.status(status).json(buildError(message));
  }
}
