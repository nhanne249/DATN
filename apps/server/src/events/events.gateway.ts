import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WsException,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../user/entities/user.entity';
import { ROLE } from '../user/enum/role';
import {
  isTokenRevoked,
  loadSessionUser,
  sessionBlockReason,
  sessionsValidAfterSeconds,
} from '../auth/session-user';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';

interface SocketUser {
  id: string;
  role: ROLE;
  propertyId: string | null;
}

const DEV_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
];

/** Same format as main.ts: comma separated CORS_ORIGINS, '*' wildcards allowed inside an entry. */
function isAllowedOrigin(origin: string): boolean {
  const configured = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowed =
    process.env.NODE_ENV === 'production'
      ? configured
      : [...configured, ...DEV_ORIGINS];
  return allowed.some((entry) => {
    if (entry === origin) return true;
    if (!entry.includes('*')) return false;
    const escaped = entry
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*');
    return new RegExp(`^${escaped}$`).test(origin);
  });
}

/**
 * The CORS option above only shapes response headers: engine.io still upgrades a cross-origin
 * WebSocket, and the accessToken cookie would authenticate it. Browsers always send Origin, so a
 * present Origin must be allowed (or the API's own host); non-browser clients send none.
 */
export function isAllowedHandshakeOrigin(
  origin: string | undefined,
  host: string | undefined,
): boolean {
  if (!origin) return true;
  if (isAllowedOrigin(origin)) return true;
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

function readCookie(
  cookieHeader: string | undefined,
  name: string,
): string | undefined {
  if (!cookieHeader) return undefined;
  const pair = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : undefined;
}

@WebSocketGateway({
  namespace: '/events',
  cors: {
    // Evaluated per handshake so CORS_ORIGINS loaded by ConfigModule is honoured
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      callback(null, !origin || isAllowedOrigin(origin));
    },
    credentials: true,
  },
})
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(EventsGateway.name);

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
  ) {}

  afterInit(server: Server) {
    // Authenticate during the handshake, before the connection is established
    server.use((socket, next) => {
      const { origin, host } = socket.handshake.headers;
      if (!isAllowedHandshakeOrigin(origin, host)) {
        this.logger.warn(`Rejected socket handshake from origin ${origin}`);
        next(new Error('Origin not allowed'));
        return;
      }
      this.authenticate(socket)
        .then((user) => {
          socket.data.user = user;
          next();
        })
        .catch(() => next(new Error('Unauthorized')));
    });
  }

  handleConnection(client: Socket) {
    if (!client.data?.user) {
      client.disconnect(true);
      return;
    }
    this.logger.log(`Client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`Client disconnected: ${client.id}`);
  }

  @SubscribeMessage('joinProperty')
  async handleJoinProperty(
    @MessageBody() propertyId: string,
    @ConnectedSocket() client: Socket,
  ) {
    const user = client.data?.user as SocketUser | undefined;
    if (!user) {
      client.disconnect(true);
      throw new WsException('Unauthorized');
    }
    if (typeof propertyId !== 'string' || !propertyId) {
      throw new WsException('propertyId is required');
    }
    if (user.role !== ROLE.ADMIN && user.propertyId !== propertyId) {
      throw new WsException('Forbidden');
    }
    await client.join(`property:${propertyId}`);
    return { joined: `property:${propertyId}` };
  }

  private async authenticate(socket: Socket): Promise<SocketUser> {
    const authToken: unknown = socket.handshake.auth?.token;
    const bearer = socket.handshake.headers.authorization;
    const token =
      (typeof authToken === 'string' && authToken) ||
      (bearer?.startsWith('Bearer ') ? bearer.slice(7) : undefined) ||
      readCookie(socket.handshake.headers.cookie, 'accessToken');
    if (!token) throw new Error('Missing token');

    const payload = await this.jwt.verifyAsync<JwtPayload>(token, {
      secret: this.config.get<string>('JWT_ACCESS_SECRET'),
    });
    if (!payload?.sub || payload.purpose) throw new Error('Invalid token');

    const user = await loadSessionUser(this.userRepo, payload.sub);
    if (
      !user ||
      sessionBlockReason(user) ||
      isTokenRevoked(sessionsValidAfterSeconds(user), payload.iat)
    ) {
      throw new Error('Session is no longer valid');
    }

    return {
      id: user.id,
      role: user.role,
      propertyId:
        user.role === ROLE.ADMIN
          ? (payload.propertyId ?? null)
          : user.propertyId,
    };
  }

  emitRoomStatusChanged(
    propertyId: string,
    payload: { roomId: string; roomNumber: string; status: string },
  ) {
    this.server.to(`property:${propertyId}`).emit('roomStatusChanged', payload);
  }

  emitBookingCreated(propertyId: string, payload: { bookingId: string }) {
    this.server.to(`property:${propertyId}`).emit('bookingCreated', payload);
  }

  emitTaskUpdated(
    propertyId: string,
    payload: { taskId: string; status: string },
  ) {
    this.server.to(`property:${propertyId}`).emit('taskUpdated', payload);
  }

  emitLaundryUpdated(
    propertyId: string,
    payload: { orderId: string; status: string },
  ) {
    this.server.to(`property:${propertyId}`).emit('laundryUpdated', payload);
  }
}
