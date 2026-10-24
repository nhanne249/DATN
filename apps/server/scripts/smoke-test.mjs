#!/usr/bin/env node
/**
 * End-to-end smoke test against a running API.
 *
 *   API_URL=http://localhost:3000/api node scripts/smoke-test.mjs
 *
 * Expects a database freshly seeded with `npm run db:init` (demo hotel "phuong-nam",
 * staff password "Password@123", admin "admin" / "Admin123@"). Run it against a throwaway
 * database only: it creates bookings, guests, a second hotel, etc.
 */
const API = (process.env.API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
const HOTEL = process.env.SMOKE_HOTEL_SLUG || 'phuong-nam';
const STAFF_PASSWORD = process.env.SMOKE_STAFF_PASSWORD || 'Password@123';
const ADMIN_PASSWORD = process.env.SMOKE_ADMIN_PASSWORD || 'Admin123@';

let passed = 0;
const failures = [];

class Client {
  constructor(name) {
    this.name = name;
    this.cookies = new Map();
  }

  async call(method, path, body, { headers = {}, raw = false } = {}) {
    const init = { method, headers: { ...headers } };
    if (this.cookies.size) {
      init.headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    if (body instanceof FormData) {
      init.body = body;
    } else if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${API}${path}`, init);
    for (const cookie of res.headers.getSetCookie?.() ?? []) {
      const [pair] = cookie.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }
    const data = json && typeof json === 'object' && 'error' in json && 'data' in json ? json.data : json;
    return { status: res.status, data, message: json?.message, raw: raw ? text : undefined };
  }

  get(path, opts) { return this.call('GET', path, undefined, opts); }
  post(path, body, opts) { return this.call('POST', path, body, opts); }
  patch(path, body, opts) { return this.call('PATCH', path, body, opts); }
  delete(path, opts) { return this.call('DELETE', path, undefined, opts); }
}

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✘ ${name}${detail !== undefined ? `\n      → ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}` : ''}`);
  }
}

const dateKey = (offsetDays) => {
  const d = new Date(Date.now() + 7 * 3600_000 + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
};
// 14:00 / 12:00 Vietnam time on a given day offset
const checkInAt = (offset) => `${dateKey(offset)}T07:00:00.000Z`;
const checkOutAt = (offset) => `${dateKey(offset)}T05:00:00.000Z`;

async function login(client, hotelSlug, username, password) {
  const res = await client.post('/auth/login', { hotelSlug, username, password });
  return res;
}

async function main() {
  console.log(`Smoke test against ${API}\n`);

  // ── Auth ────────────────────────────────────────────────────────────────
  console.log('Auth');
  const admin = new Client('admin');
  const adminLogin = await login(admin, 'admin', 'admin', ADMIN_PASSWORD);
  check('super admin logs in with hotel slug "admin"', adminLogin.status === 200 || adminLogin.status === 201, adminLogin);

  const manager = new Client('manager');
  const managerLogin = await login(manager, HOTEL, 'manager', STAFF_PASSWORD);
  check('manager logs in', [200, 201].includes(managerLogin.status), managerLogin);
  const propertyId = managerLogin.data?.user?.propertyId;
  check('login returns the manager propertyId', !!propertyId, managerLogin.data);
  check('tokens are not returned in the body', !JSON.stringify(managerLogin.data ?? {}).match(/accessToken|refreshToken/));

  const anon = new Client('anon');
  const badLogin = await login(anon, HOTEL, 'manager', 'wrong-password');
  check('wrong password → 401', badLogin.status === 401, badLogin);

  // ── Tenant isolation / data exposure ────────────────────────────────────
  console.log('\nTenant isolation');
  const propsList = await manager.get('/properties');
  check('staff cannot list all properties', propsList.status === 403, propsList.status);
  const ownProp = await manager.get(`/properties/${propertyId}`);
  check('staff can read own property', ownProp.status === 200, ownProp);
  check('property response has no user secrets', !JSON.stringify(ownProp.data ?? {}).match(/"password"|hashedRefreshToken|twoFactorSecret/));
  const staffList = await manager.get('/users/internal');
  check('staff list loads', staffList.status === 200 && Array.isArray(staffList.data), staffList);
  check('staff list has no password hashes', !JSON.stringify(staffList.data ?? []).match(/"password"|hashedRefreshToken|twoFactorSecret/));

  // Second hotel: register → approve → login
  const suffix = Date.now().toString(36);
  const otherSlug = `smoke-${suffix}`;
  const register = await anon.post('/auth/register', {
    hotelName: 'Smoke Hotel',
    hotelSlug: otherSlug,
    ownerName: 'Smoke Owner',
    username: 'owner',
    password: STAFF_PASSWORD,
  });
  check('a new hotel can register (pending approval)', [200, 201].includes(register.status) && register.data?.waitingApproval !== undefined, register);
  const adminProps = await admin.get('/admin/properties');
  const otherProperty = (adminProps.data ?? []).find?.((p) => p.slug === otherSlug);
  check('admin sees the pending hotel', !!otherProperty, adminProps.status);
  if (otherProperty) {
    const approve = await admin.patch(`/admin/properties/${otherProperty.id}/approve`, {});
    check('admin approves the hotel', [200, 201].includes(approve.status), approve);
  }
  const owner = new Client('owner');
  const ownerLogin = await login(owner, otherSlug, 'owner', STAFF_PASSWORD);
  check('owner of the second hotel logs in', [200, 201].includes(ownerLogin.status), ownerLogin);
  const otherPropertyId = ownerLogin.data?.user?.propertyId;

  // ── Rooms / guests / bookings ───────────────────────────────────────────
  console.log('\nBookings');
  const rooms = await manager.get(`/rooms?propertyId=${propertyId}`);
  const roomList = Array.isArray(rooms.data) ? rooms.data : rooms.data?.items ?? [];
  check('rooms load', rooms.status === 200 && roomList.length > 0, rooms.status);
  const room = roomList[roomList.length - 1];

  const guest = await manager.post('/guests', { name: 'Smoke Guest', phone: '0901234567', propertyId });
  check('guest created', [200, 201].includes(guest.status) && guest.data?.id, guest);

  // Far in the future so seeded bookings don't collide
  const base = 200 + Math.floor(Math.random() * 100);
  const booking = await manager.post('/bookings', {
    checkIn: checkInAt(base),
    checkOut: checkOutAt(base + 2),
    guestId: guest.data?.id,
    propertyId,
    rooms: [{ roomId: room?.id, priceAtBooking: 500000 }],
  });
  check('booking created', [200, 201].includes(booking.status) && booking.data?.id, booking);
  const bookingId = booking.data?.id;
  check('total is a number = 2 nights × 500,000', booking.data?.totalAmount === 1000000, booking.data?.totalAmount);

  const overlap = await manager.post('/bookings', {
    checkIn: checkInAt(base + 1),
    checkOut: checkOutAt(base + 3),
    guestId: guest.data?.id,
    propertyId,
    rooms: [{ roomId: room?.id, priceAtBooking: 500000 }],
  });
  check('overlapping booking on the same room → 400', overlap.status === 400, overlap);

  const reversed = await manager.post('/bookings', {
    checkIn: checkInAt(base + 10),
    checkOut: checkOutAt(base + 8),
    guestId: guest.data?.id,
    propertyId,
    rooms: [{ roomId: room?.id, priceAtBooking: 500000 }],
  });
  check('check-out before check-in → 400', reversed.status === 400, reversed);

  // Concurrent double booking of the same room
  const raceBody = {
    checkIn: checkInAt(base + 20),
    checkOut: checkOutAt(base + 21),
    guestId: guest.data?.id,
    propertyId,
    rooms: [{ roomId: room?.id, priceAtBooking: 500000 }],
  };
  const race = await Promise.all([1, 2, 3, 4].map(() => manager.post('/bookings', raceBody)));
  const raceCreated = race.filter((r) => [200, 201].includes(r.status)).length;
  check('4 concurrent bookings of one room → exactly 1 succeeds', raceCreated === 1, race.map((r) => r.status));

  const extend = await manager.patch(`/bookings/${bookingId}`, { checkOut: checkOutAt(base + 3) });
  check('extending the stay recomputes the total (3 nights)', extend.status === 200 && extend.data?.totalAmount === 1500000, extend.data ?? extend);

  const ignored = await manager.patch(`/bookings/${bookingId}`, { notes: 'smoke', totalAmount: 1 });
  check('client-supplied totalAmount is ignored', ignored.status === 200 && ignored.data?.totalAmount === 1500000, ignored.data?.totalAmount);

  const overpay = await manager.post(`/bookings/${bookingId}/payments`, { amount: 99_000_000, paymentMethod: 'CASH' });
  check('payment above the balance → 400', overpay.status === 400, overpay);
  const negative = await manager.post(`/bookings/${bookingId}/payments`, { amount: -5, paymentMethod: 'CASH' });
  check('negative payment → 400', negative.status === 400, negative);
  const pay = await manager.post(`/bookings/${bookingId}/payments`, { amount: 500000, paymentMethod: 'CASH' });
  check('valid payment accepted', [200, 201].includes(pay.status), pay);
  const afterPay = await manager.get(`/bookings/${bookingId}`);
  check('remaining balance = 1,000,000 after paying 500,000', afterPay.data?.remainingAmount === 1000000, afterPay.data?.remainingAmount);

  const checkInEarly = await manager.patch(`/bookings/${bookingId}`, { status: 'CHECKED_IN' });
  check('check-in allowed from CONFIRMED/PENDING', checkInEarly.status === 200, checkInEarly);
  const checkout = await manager.patch(`/bookings/${bookingId}`, { status: 'CHECKED_OUT' });
  check('check-out allowed from CHECKED_IN', checkout.status === 200, checkout);
  const reopen = await manager.patch(`/bookings/${bookingId}`, { status: 'CONFIRMED' });
  check('CHECKED_OUT → CONFIRMED rejected', reopen.status === 400, reopen);

  const guestDelete = await manager.delete(`/guests/${guest.data?.id}`);
  check('deleting a guest with bookings is refused', guestDelete.status === 400 || guestDelete.status === 409, guestDelete);

  const listRange = await manager.get(`/bookings?propertyId=${propertyId}&startDate=${dateKey(base)}&endDate=${dateKey(base + 30)}`);
  const inRange = (Array.isArray(listRange.data) ? listRange.data : listRange.data?.items ?? []).map((b) => b.id);
  check('date-range listing returns overlapping bookings', inRange.includes(bookingId), listRange.status);

  // ── Cross-tenant access ─────────────────────────────────────────────────
  console.log('\nCross-tenant');
  if (otherPropertyId) {
    const foreignBooking = await owner.get(`/bookings/${bookingId}`);
    check('other hotel cannot read this booking', [403, 404].includes(foreignBooking.status), foreignBooking.status);
    const foreignList = await owner.get(`/bookings?propertyId=${propertyId}`);
    check('other hotel cannot list this hotel bookings via ?propertyId', foreignList.status === 403, foreignList.status);
    const ownList = await owner.get('/bookings');
    const leaked = (Array.isArray(ownList.data) ? ownList.data : ownList.data?.items ?? []).some((b) => b.propertyId === propertyId);
    check('listing without propertyId only returns own bookings', ownList.status === 200 && !leaked, ownList.status);
    const expenses = await owner.get('/finance/expenses');
    const leakedExpense = (Array.isArray(expenses.data) ? expenses.data : []).some((e) => e.propertyId === propertyId);
    check('expenses are scoped to the caller hotel', expenses.status === 200 && !leakedExpense, expenses.status);
    const bodySwap = await owner.post(`/guests?propertyId=${otherPropertyId}`, { name: 'Intruder', propertyId });
    check('query/body propertyId mismatch is rejected', bodySwap.status === 403, bodySwap.status);
  }

  // ── Inventory arithmetic ────────────────────────────────────────────────
  console.log('\nInventory & reports');
  const item = await manager.post('/inventory/items', { propertyId, name: `Smoke soap ${suffix}`, unit: 'cái', minStock: 1 });
  check('inventory item created', [200, 201].includes(item.status), item);
  if (item.data?.id) {
    await manager.post('/inventory/transactions', { propertyId, itemId: item.data.id, type: 'IN', quantity: 10 });
    const second = await manager.post('/inventory/transactions', { propertyId, itemId: item.data.id, type: 'IN', quantity: 5 });
    check('stock-in adds numerically (10 + 5 = 15)', Number(second.data?.stockAfter) === 15, second.data);
    const zero = await manager.post('/inventory/transactions', { propertyId, itemId: item.data.id, type: 'IN', quantity: 0 });
    check('zero quantity stock-in → 400', zero.status === 400, zero.status);
  }

  const revenue = await manager.get(`/reports/revenue?propertyId=${propertyId}&startDate=${dateKey(-30)}&endDate=${dateKey(0)}`);
  check('revenue report loads', revenue.status === 200, revenue);
  check('revenue report contains numbers, not concatenated strings', !JSON.stringify(revenue.data ?? {}).match(/"\d+\.\d{2}\d/), JSON.stringify(revenue.data).slice(0, 200));
  const badRange = await manager.get(`/reports/revenue?propertyId=${propertyId}&startDate=not-a-date&endDate=${dateKey(0)}`);
  check('invalid report date → 400', badRange.status === 400, badRange.status);

  // ── Public website ──────────────────────────────────────────────────────
  console.log('\nPublic website');
  const pub = await anon.get(`/public/${HOTEL}`);
  check('public config loads', pub.status === 200, pub.status);
  const pubRooms = await anon.get(`/public/${HOTEL}/rooms`);
  check('public rooms is an array', Array.isArray(pubRooms.data), pubRooms.status);
  const pendingHotel = await anon.get('/public/this-hotel-does-not-exist');
  check('unknown slug → 404', pendingHotel.status === 404, pendingHotel.status);
  const pubReversed = await anon.post(`/public/${HOTEL}/bookings`, {
    guestName: 'Web Guest', guestPhone: '0901234567', roomTypeId: pubRooms.data?.[0]?.id,
    checkIn: dateKey(12), checkOut: dateKey(10),
  });
  check('public booking with reversed dates → 400', pubReversed.status === 400, pubReversed.status);
  const pubPast = await anon.post(`/public/${HOTEL}/bookings`, {
    guestName: 'Web Guest', guestPhone: '0901234567', roomTypeId: pubRooms.data?.[0]?.id,
    checkIn: dateKey(-3), checkOut: dateKey(-1),
  });
  check('public booking in the past → 400', pubPast.status === 400, pubPast.status);
  const pubOk = await anon.post(`/public/${HOTEL}/bookings`, {
    guestName: '<img src=x onerror=alert(1)>', guestPhone: '0901234567', roomTypeId: pubRooms.data?.[0]?.id,
    checkIn: dateKey(40), checkOut: dateKey(41),
  });
  check('public booking succeeds and returns bookingCode', [200, 201].includes(pubOk.status) && !!pubOk.data?.bookingCode, pubOk);

  // ── CSRF / uploads ──────────────────────────────────────────────────────
  console.log('\nCSRF & uploads');
  const csrf = await manager.post('/guests', { name: 'CSRF', propertyId }, { headers: { origin: 'https://evil.example' } });
  check('cross-site POST with a foreign Origin → 403', csrf.status === 403, csrf.status);

  const html = new FormData();
  html.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
  const htmlUpload = await manager.post('/media/upload', html);
  check('HTML upload rejected', htmlUpload.status === 400 || htmlUpload.status === 415, htmlUpload.status);
  const png = new FormData();
  const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  png.append('file', new Blob([pngBytes], { type: 'image/png' }), 'pixel.png');
  const pngUpload = await manager.post('/media/upload', png);
  check('PNG upload accepted', [200, 201].includes(pngUpload.status), pngUpload);
  const uploadedUrl = pngUpload.data?.url;
  if (uploadedUrl) {
    const path = uploadedUrl.replace(/^.*\/api/, '');
    const res = await fetch(`${API}${path}`);
    check('uploads are served with nosniff + sandbox CSP', res.headers.get('x-content-type-options') === 'nosniff' && /sandbox/.test(res.headers.get('content-security-policy') ?? ''), Object.fromEntries(res.headers));
  }

  // ── Sessions ────────────────────────────────────────────────────────────
  console.log('\nSessions');
  const logout = await manager.post('/auth/logout', {});
  check('logout succeeds', [200, 201].includes(logout.status), logout);
  const afterLogout = await manager.get('/users/internal');
  check('requests after logout are unauthorized', afterLogout.status === 401, afterLogout.status);

  // ── Rate limiting (last: it exhausts the login quota for this IP) ───────
  console.log('\nRate limiting');
  const attempts = [];
  for (let i = 0; i < 12; i++) attempts.push(await login(anon, HOTEL, 'frontdesk2', 'wrong'));
  check('login is rate limited (429 after ~10/min)', attempts.some((r) => r.status === 429), attempts.map((r) => r.status));

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('Failed:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
