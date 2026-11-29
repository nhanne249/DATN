import { isAllowedHandshakeOrigin } from './events.gateway';

describe('EventsGateway handshake origin', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it('refuses a browser handshake from a foreign origin', () => {
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://app.hotel.vn,https://*.hotel.vn';
    expect(
      isAllowedHandshakeOrigin('https://evil.example', 'api.hotel.vn'),
    ).toBe(false);
    expect(isAllowedHandshakeOrigin('not a url', 'api.hotel.vn')).toBe(false);
  });

  it('accepts configured origins, the API own host and non-browser clients', () => {
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://app.hotel.vn,https://*.hotel.vn';
    expect(
      isAllowedHandshakeOrigin('https://app.hotel.vn', 'api.hotel.vn'),
    ).toBe(true);
    expect(
      isAllowedHandshakeOrigin('https://booking.hotel.vn', 'api.hotel.vn'),
    ).toBe(true);
    expect(
      isAllowedHandshakeOrigin('https://api.hotel.vn', 'api.hotel.vn'),
    ).toBe(true);
    expect(isAllowedHandshakeOrigin(undefined, 'api.hotel.vn')).toBe(true);
  });
});
