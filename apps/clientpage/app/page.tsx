'use client';
import { useState, useEffect, useCallback } from 'react';
import { format } from 'date-fns';
import {
  MapPin, Phone, Mail, Star, ChevronDown, Menu, X, CheckCircle,
  Clock, Wifi, Car, Coffee, Dumbbell, Waves, Utensils, Building2,
  CalendarDays, Users, Copy, Sparkles, ArrowRight, Shield,
} from 'lucide-react';

// ── Config ──────────────────────────────────────────────────────────────────
const API_BASE = (() => {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!raw) return '/api';
  return raw.endsWith('/api') ? raw : `${raw}/api`;
})();
const SLUG = process.env.NEXT_PUBLIC_HOTEL_SLUG || 'my-hotel';

// The API wraps every payload as { error, message, data }
/** Today's date in the hotel's timezone (Asia/Ho_Chi_Minh) as 'yyyy-MM-dd', whatever the visitor's timezone. */
const vnTodayKey = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

/** 'yyyy-MM-dd' + n days, computed on the calendar date (no timezone involved). */
const addDaysKey = (key: string, days: number): string =>
  new Date(Date.parse(`${key}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/** 'yyyy-MM-dd' → 'dd/MM/yyyy' without going through a local Date (which can shift the day). */
const displayKey = (key: string): string => key.split('-').reverse().join('/');

const readData = async <T,>(res: Response): Promise<T> => {
  const body = await res.json();
  return body && typeof body === 'object' && 'error' in body && 'data' in body ? body.data : body;
};

// ── Types ───────────────────────────────────────────────────────────────────
interface HotelConfig {
  hotelName?: string;
  tagline?: string;
  description?: string;
  primaryColor?: string;
  accentColor?: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  phone?: string;
  email?: string;
  address?: string;
  amenities?: string | Array<string | { title?: string }>;
  promotions?: string | Promotion[];
  property?: {
    name?: string;
    phone?: string;
    email?: string;
    address?: string;
    checkInTime?: string;
    checkOutTime?: string;
  };
  stats?: {
    totalRooms?: number;
    roomTypesCount?: number;
    amenitiesCount?: number;
  };
}

interface RoomType {
  id: string;
  name: string;
  description?: string;
  basePrice?: number;
  maxAdults?: number;
  maxChildren?: number;
  availableCount?: number;
  ratePlans?: { basePrice?: number }[];
  rooms?: { photos?: string[] }[];
  assets?: { name: string; quantity?: number }[];
}

interface Promotion {
  title: string;
  description?: string;
  discount?: number;
  validUntil?: string;
}

interface BookingResult {
  bookingCode: string;
}

// ── Amenity icons ───────────────────────────────────────────────────────────
const AMENITY_ICONS: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  'Wifi miễn phí': Wifi,
  'Bãi đỗ xe': Car,
  'Bữa sáng': Coffee,
  Gym: Dumbbell,
  'Hồ bơi': Waves,
  'Nhà hàng': Utensils,
};

// ── Skeleton components ─────────────────────────────────────────────────────
function RoomSkeleton() {
  return (
    <div className="rounded-2xl border border-gray-100 overflow-hidden bg-white">
      <div className="h-56 skeleton" />
      <div className="p-6 space-y-3">
        <div className="h-5 skeleton w-2/3" />
        <div className="h-3 skeleton w-full" />
        <div className="h-3 skeleton w-1/2" />
        <div className="flex justify-between items-center pt-2">
          <div className="h-7 skeleton w-24" />
          <div className="h-10 skeleton w-20 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────
export default function HomePage() {
  const [config, setConfig] = useState<HotelConfig | null>(null);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [loading, setLoading] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Booking form state
  const [checkIn, setCheckIn] = useState(vnTodayKey);
  const [checkOut, setCheckOut] = useState(() => addDaysKey(vnTodayKey(), 1));
  const [searchError, setSearchError] = useState('');
  const [availability, setAvailability] = useState<RoomType[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  // Booking modal state
  const [bookingRoom, setBookingRoom] = useState<RoomType | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [booking, setBooking] = useState(false);
  const [bookingResult, setBookingResult] = useState<BookingResult | null>(null);
  const [formError, setFormError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [cfgRes, roomsRes] = await Promise.all([
          fetch(`${API_BASE}/public/${SLUG}`, { cache: 'no-store' }),
          fetch(`${API_BASE}/public/${SLUG}/rooms`, { cache: 'no-store' }),
        ]);
        if (cfgRes.ok) setConfig(await readData<HotelConfig>(cfgRes));
        if (roomsRes.ok) {
          const rooms = await readData<RoomType[]>(roomsRes);
          setRoomTypes(Array.isArray(rooms) ? rooms : []);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const searchAvailability = async () => {
    if (checkOut <= checkIn) {
      setSearchError('Ngày trả phòng phải sau ngày nhận phòng.');
      return;
    }
    setSearching(true);
    setSearched(false);
    setSearchError('');
    try {
      const res = await fetch(
        `${API_BASE}/public/${SLUG}/availability?checkIn=${checkIn}&checkOut=${checkOut}`,
        { cache: 'no-store' },
      );
      if (res.ok) {
        const rooms = await readData<RoomType[]>(res);
        setAvailability(Array.isArray(rooms) ? rooms : []);
        setSearched(true);
        document.getElementById('rooms')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        const data = await res.json().catch(() => null);
        const message = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
        setSearchError(message || 'Không thể tìm phòng trống. Vui lòng thử lại.');
      }
    } catch (e) {
      console.error(e);
      setSearchError('Lỗi kết nối. Vui lòng thử lại.');
    } finally {
      setSearching(false);
    }
  };

  // Keep the stay at least one night: moving check-in past check-out pushes check-out along
  const changeCheckIn = (value: string) => {
    if (!value) return;
    setCheckIn(value);
    if (checkOut <= value) setCheckOut(addDaysKey(value, 1));
  };

  // Typing into a date field emits partial values: accept them, clamp only once the field is left
  const changeCheckOut = (value: string) => {
    if (value) setCheckOut(value);
  };
  const clampCheckOut = () => {
    if (checkOut <= checkIn) setCheckOut(addDaysKey(checkIn, 1));
  };

  const submitBooking = async () => {
    setFormError('');
    if (!guestName.trim() || !guestPhone.trim()) {
      setFormError('Vui lòng nhập họ tên và số điện thoại.');
      return;
    }
    if (!/^[0-9]{9,11}$/.test(guestPhone.replace(/\s/g, ''))) {
      setFormError('Số điện thoại không hợp lệ (9-11 chữ số).');
      return;
    }
    if (!bookingRoom) return;

    setBooking(true);
    try {
      const res = await fetch(`${API_BASE}/public/${SLUG}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          guestName: guestName.trim(),
          guestPhone: guestPhone.trim(),
          guestEmail: guestEmail.trim() || undefined,
          notes: notes.trim() || undefined,
          roomTypeId: bookingRoom.id,
          checkIn,
          checkOut,
        }),
      });
      if (res.ok) {
        setBookingResult(await readData<BookingResult>(res));
        setBookingRoom(null);
        setFormError('');
      } else {
        const data = await res.json().catch(() => null);
        setFormError(data?.message || 'Đặt phòng thất bại. Vui lòng thử lại.');
      }
    } catch {
      setFormError('Lỗi kết nối. Vui lòng thử lại.');
    } finally {
      setBooking(false);
    }
  };

  const copyBookingCode = useCallback(() => {
    if (!bookingResult?.bookingCode) return;
    navigator.clipboard.writeText(bookingResult.bookingCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [bookingResult]);

  const nights = Math.max(1, Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000));

  const primaryColor = config?.primaryColor || '#2563eb';
  const accentColor = config?.accentColor || '#10b981';
  const hotelName = config?.hotelName || config?.property?.name || 'Khách sạn của chúng tôi';
  const tagline = config?.tagline || 'Nơi nghỉ ngơi lý tưởng cho bạn';
  const description =
    config?.description || 'Chào mừng bạn đến với không gian nghỉ dưỡng tuyệt vời của chúng tôi.';

  let amenities: string[] = ['Wifi miễn phí', 'Bãi đỗ xe', 'Bữa sáng', 'Gym'];
  if (config?.amenities !== undefined) {
    try {
      const parsed =
        typeof config.amenities === 'string' ? JSON.parse(config.amenities) : config.amenities;
      if (Array.isArray(parsed)) {
        amenities = parsed
          .map((item) => (typeof item === 'string' ? item.trim() : item?.title?.trim() || ''))
          .filter(Boolean);
      }
    } catch {}
  }

  let promotions: Promotion[] = [];
  if (config?.promotions) {
    try {
      const parsed =
        typeof config.promotions === 'string' ? JSON.parse(config.promotions) : config.promotions;
      if (Array.isArray(parsed)) {
        promotions = parsed.filter((p) => p && typeof p.title === 'string' && p.title.trim());
      }
    } catch {}
  }

  const totalRoomsCount =
    config?.stats?.totalRooms ??
    roomTypes.reduce(
      (sum, rt) => sum + (rt.availableCount ?? rt.rooms?.length ?? 0),
      0,
    );
  const roomTypesCount = config?.stats?.roomTypesCount ?? roomTypes.length;
  const amenitiesCount = config?.stats?.amenitiesCount ?? amenities.length;
  const contactPhone = config?.phone || config?.property?.phone || '';
  const contactEmail = config?.email || config?.property?.email || '';
  const contactAddress = config?.address || config?.property?.address || '';

  const navLinks = [
    { label: 'Trang chủ', href: '#hero' },
    { label: 'Phòng', href: '#rooms' },
    ...(amenities.length > 0 ? [{ label: 'Tiện ích', href: '#amenities' }] : []),
    ...(promotions.length > 0 ? [{ label: 'Ưu đãi', href: '#promotions' }] : []),
    { label: 'Liên hệ', href: '#contact' },
  ];

  // ── Loading ─────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-white">
        {/* Nav skeleton */}
        <div className="fixed top-0 w-full z-50 bg-white/90 backdrop-blur-md border-b border-gray-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-16">
            <div className="h-6 skeleton w-40" />
            <div className="hidden md:flex gap-6">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-4 skeleton w-16" />
              ))}
            </div>
          </div>
        </div>
        {/* Hero skeleton */}
        <div className="h-screen bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center">
          <div className="text-center space-y-4">
            <div className="h-8 skeleton w-64 mx-auto" />
            <div className="h-12 skeleton w-96 mx-auto" />
            <div className="h-5 skeleton w-72 mx-auto" />
          </div>
        </div>
        {/* Room skeletons */}
        <div className="max-w-7xl mx-auto px-4 py-16">
          <div className="h-8 skeleton w-48 mx-auto mb-8" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {[1, 2, 3].map((i) => (
              <RoomSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Main render ───────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-white font-sans">
      {/* ─── NAV ──────────────────────────────────────────────────────── */}
      <nav className="fixed top-0 w-full z-50 bg-white/80 backdrop-blur-xl border-b border-gray-100/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-16">
          <a href="#hero" className="flex items-center gap-2 group">
            {config?.logoUrl ? (
              <img
                src={config.logoUrl}
                alt={hotelName}
                className="w-8 h-8 rounded-lg object-cover border border-gray-100 transition-transform group-hover:scale-105"
              />
            ) : (
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm font-bold transition-transform group-hover:scale-105"
                style={{ background: primaryColor }}
              >
                {hotelName.charAt(0)}
              </div>
            )}
            <span className="text-lg font-bold text-gray-900 hidden sm:block">{hotelName}</span>
          </a>

          <div className="hidden md:flex items-center gap-1">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="px-3 py-2 text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-all"
              >
                {link.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <a
              href="#booking"
              className="hidden md:inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-white text-sm font-semibold transition-all hover:shadow-lg hover:scale-[1.02] active:scale-[0.98]"
              style={{ background: primaryColor }}
            >
              <CalendarDays className="w-4 h-4" />
              Đặt phòng
            </a>
            <button
              className="md:hidden p-2 rounded-lg hover:bg-gray-100 transition-colors"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        <div
          className={`md:hidden overflow-hidden transition-all duration-300 ${
            mobileMenuOpen ? 'max-h-80 border-t border-gray-100' : 'max-h-0'
          }`}
        >
          <div className="bg-white px-4 py-3 space-y-1">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="block px-3 py-2.5 text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-50 rounded-lg transition-colors"
                onClick={() => setMobileMenuOpen(false)}
              >
                {link.label}
              </a>
            ))}
            <a
              href="#booking"
              className="block px-3 py-2.5 text-sm font-semibold text-white rounded-lg text-center mt-2"
              style={{ background: primaryColor }}
              onClick={() => setMobileMenuOpen(false)}
            >
              Đặt phòng ngay
            </a>
          </div>
        </div>
      </nav>

      {/* ─── HERO ─────────────────────────────────────────────────────── */}
      <section
        id="hero"
        className="relative min-h-[85vh] md:min-h-screen flex items-center justify-center overflow-hidden"
      >
        <div
          className="absolute inset-0"
          style={{
            background: config?.bannerUrl
              ? `url(${config.bannerUrl}) center/cover no-repeat`
              : `linear-gradient(135deg, ${primaryColor} 0%, ${primaryColor}dd 40%, ${accentColor} 100%)`,
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/30 to-black/60" />

        {/* Decorative elements */}
        <div className="absolute top-20 left-10 w-72 h-72 bg-white/5 rounded-full blur-3xl" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-white/5 rounded-full blur-3xl" />

        <div className="relative z-10 text-center text-white px-4 max-w-4xl mx-auto">
          <div className="flex items-center justify-center gap-1.5 mb-6 animate-fade-in-up">
            {[...Array(5)].map((_, i) => (
              <Star key={i} className="w-4 h-4 fill-amber-400 text-amber-400" />
            ))}
            <span className="text-sm text-white/70 ml-2 font-medium">5 Sao</span>
          </div>

          <h1 className="text-4xl sm:text-5xl md:text-7xl font-extrabold mb-4 animate-fade-in-up animate-delay-100 tracking-tight">
            {hotelName}
          </h1>

          <p className="text-lg sm:text-xl md:text-2xl text-white/80 mb-10 font-light max-w-2xl mx-auto animate-fade-in-up animate-delay-200">
            {tagline}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 animate-fade-in-up animate-delay-300">
            <a
              href="#booking"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-full text-white font-bold text-base shadow-2xl transition-all hover:shadow-3xl hover:scale-[1.03] active:scale-[0.98]"
              style={{ background: accentColor }}
            >
              Đặt phòng ngay
              <ArrowRight className="w-4 h-4" />
            </a>
            <a
              href="#rooms"
              className="inline-flex items-center gap-2 px-8 py-4 rounded-full text-white/90 font-semibold text-base border border-white/30 hover:bg-white/10 transition-all"
            >
              Xem phòng
            </a>
          </div>
        </div>

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 animate-bounce text-white/40">
          <ChevronDown className="w-6 h-6" />
        </div>
      </section>

      {/* ─── SEARCH BAR ───────────────────────────────────────────────── */}
      <section id="booking" className="py-12 px-4 bg-gray-50 scroll-mt-16">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-8">
            <h2 className="text-2xl md:text-3xl font-bold text-gray-900">Kiểm tra phòng trống</h2>
            <p className="text-gray-500 mt-2 text-sm">
              Chọn ngày nhận và trả phòng để tìm phòng phù hợp
            </p>
          </div>

          <div className="bg-white rounded-2xl shadow-xl shadow-gray-200/50 p-4 sm:p-6 flex flex-col md:flex-row gap-3 items-end border border-gray-100">
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
                Nhận phòng
              </label>
              <div className="relative">
                <CalendarDays className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => changeCheckIn(e.target.value)}
                  min={vnTodayKey()}
                  className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-gray-800 focus:outline-none focus:ring-2 focus:border-transparent font-medium text-sm transition-shadow"
                  style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                />
              </div>
            </div>

            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold text-gray-500 mb-1.5 uppercase tracking-wider">
                Trả phòng
              </label>
              <div className="relative">
                <CalendarDays className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => changeCheckOut(e.target.value)}
                  onBlur={clampCheckOut}
                  min={addDaysKey(checkIn, 1)}
                  className="w-full border border-gray-200 rounded-xl pl-10 pr-4 py-3 text-gray-800 focus:outline-none focus:ring-2 focus:border-transparent font-medium text-sm transition-shadow"
                  style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                />
              </div>
            </div>

            <button
              onClick={searchAvailability}
              disabled={searching}
              className="w-full md:w-auto px-8 py-3 rounded-xl text-white font-semibold text-sm transition-all hover:shadow-lg hover:scale-[1.02] active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed shrink-0 flex items-center justify-center gap-2"
              style={{ background: primaryColor }}
            >
              {searching ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Đang tìm...
                </>
              ) : (
                <>
                  Tìm phòng
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>

          {searchError && (
            <p role="alert" className="mt-4 text-center text-sm font-medium text-red-600">
              {searchError}
            </p>
          )}

          {searched && (
            <div className="flex items-center justify-center gap-2 mt-4 text-sm text-gray-500">
              <CalendarDays className="w-4 h-4" />
              <span>
                Phòng trống từ{' '}
                <strong className="text-gray-700">
                  {displayKey(checkIn)}
                </strong>{' '}
                đến{' '}
                <strong className="text-gray-700">
                  {displayKey(checkOut)}
                </strong>{' '}
                <span
                  className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold text-white ml-1"
                  style={{ background: primaryColor }}
                >
                  {nights} đêm
                </span>
              </span>
            </div>
          )}
        </div>
      </section>

      {/* ─── ROOMS ────────────────────────────────────────────────────── */}
      <section id="rooms" className="py-16 md:py-20 px-4 bg-white scroll-mt-16">
        <div className="max-w-7xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-bold text-gray-900">Danh sách phòng</h2>
            <p className="text-gray-500 mt-2">
              Chọn loại phòng phù hợp với nhu cầu của bạn
            </p>
          </div>

          {searching ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {[1, 2, 3].map((i) => (
                <RoomSkeleton key={i} />
              ))}
            </div>
          ) : (searched ? availability : roomTypes).length === 0 ? (
            <div className="text-center py-16">
              <Building2 className="w-16 h-16 text-gray-300 mx-auto mb-4" />
              <p className="text-gray-500 text-lg">Chưa có loại phòng nào</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 md:gap-8">
              {(searched ? availability : roomTypes).map((rt) => {
                const price = rt.ratePlans?.[0]?.basePrice ?? rt.basePrice ?? 0;
                const isAvail = !searched || (rt.availableCount ?? 1) > 0;
                const allRoomPhotos = rt.rooms?.flatMap((r) => r.photos || []) || [];
                const photos = allRoomPhotos.length > 0 ? [allRoomPhotos[0]] : [];

                return (
                  <div
                    key={rt.id}
                    className={`rounded-2xl border overflow-hidden transition-all bg-white group ${
                      isAvail
                        ? 'border-gray-100 shadow-md hover:shadow-xl hover:border-gray-200 hover:-translate-y-1'
                        : 'border-gray-100 opacity-60'
                    }`}
                  >
                    {/* Image */}
                    <div
                      className="h-52 sm:h-56 relative overflow-hidden"
                      style={{
                        background: `linear-gradient(135deg, ${primaryColor}15, ${accentColor}20)`,
                      }}
                    >
                      {photos.length > 0 ? (
                        <img
                          src={photos[0]}
                          alt={rt.name}
                          className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                        />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Building2
                            className="w-16 h-16 transition-transform duration-700 group-hover:scale-110"
                            style={{ color: `${primaryColor}40` }}
                          />
                        </div>
                      )}

                      {searched && (
                        <div
                          className={`absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-bold text-white shadow-lg backdrop-blur-sm ${
                            isAvail ? 'bg-emerald-500/90' : 'bg-red-500/90'
                          }`}
                        >
                          {isAvail ? `Còn ${rt.availableCount} phòng` : 'Hết phòng'}
                        </div>
                      )}

                      {photos.length === 0 && (
                        <div className="absolute bottom-3 left-3">
                          <span className="px-2 py-1 rounded-md bg-black/40 text-white text-xs backdrop-blur-sm">
                            Ảnh mẫu
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className="p-5">
                      <h3 className="text-lg font-bold text-gray-900 mb-1">{rt.name}</h3>
                      <p className="text-gray-500 text-sm mb-3 line-clamp-2 leading-relaxed">
                        {rt.description || 'Phòng tiện nghi, thoải mái với đầy đủ tiện ích.'}
                      </p>

                      <div className="flex items-center gap-3 text-sm text-gray-500 mb-3">
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" />
                          {rt.maxAdults || 2} người lớn
                        </span>
                        {(rt.maxChildren ?? 0) > 0 && (
                          <span className="flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
                            {rt.maxChildren} trẻ em
                          </span>
                        )}
                      </div>

                      {/* Assets */}
                      {rt.assets && rt.assets.length > 0 && (
                        <div className="mb-4">
                          <div className="flex flex-wrap gap-1.5">
                            {rt.assets.slice(0, 5).map((asset, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-gray-50 text-xs text-gray-600 border border-gray-100"
                              >
                                {asset.name}
                                {(asset.quantity ?? 0) > 1 && (
                                  <span className="text-gray-400">×{asset.quantity}</span>
                                )}
                              </span>
                            ))}
                            {rt.assets.length > 5 && (
                              <span className="text-xs text-gray-400">
                                +{rt.assets.length - 5}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Price & CTA */}
                      <div className="flex items-center justify-between pt-3 border-t border-gray-50">
                        <div>
                          <span
                            className="text-xl font-extrabold"
                            style={{ color: primaryColor }}
                          >
                            {Number(price).toLocaleString('vi-VN')}đ
                          </span>
                          <span className="text-xs text-gray-400 ml-0.5">/đêm</span>
                        </div>
                        {isAvail ? (
                          <button
                            onClick={() => {
                              setBookingRoom(rt);
                              setFormError('');
                              setGuestName('');
                              setGuestPhone('');
                              setGuestEmail('');
                              setNotes('');
                            }}
                            className="px-4 py-2 rounded-xl text-white font-semibold text-sm transition-all hover:shadow-md hover:scale-[1.02] active:scale-[0.98]"
                            style={{ background: accentColor }}
                          >
                            Đặt ngay
                          </button>
                        ) : (
                          <span className="px-4 py-2 rounded-xl bg-gray-100 text-gray-400 text-sm font-semibold cursor-not-allowed">
                            Hết phòng
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ─── ABOUT ────────────────────────────────────────────────────── */}
      <section className="py-16 md:py-20 px-4 bg-gray-50">
        <div className="max-w-5xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-bold text-gray-900">Về chúng tôi</h2>
            <div
              className="w-12 h-1 rounded-full mx-auto mt-3"
              style={{ background: primaryColor }}
            />
          </div>

          <div className="grid md:grid-cols-2 gap-12 items-center">
            <div>
              <p className="text-gray-600 text-lg leading-relaxed mb-6">{description}</p>
              <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4" style={{ color: primaryColor }} />
                  <span>Đảm bảo an toàn & bảo mật thông tin khách hàng</span>
                </div>
                {(config?.property?.checkInTime || config?.property?.checkOutTime) && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4" style={{ color: primaryColor }} />
                    <span>
                      Nhận phòng {config?.property?.checkInTime || '14:00'} · Trả phòng{' '}
                      {config?.property?.checkOutTime || '12:00'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              {[
                { label: 'Tổng số phòng', value: String(totalRoomsCount) },
                { label: 'Hạng phòng', value: String(roomTypesCount) },
                { label: 'Tiện ích', value: String(amenitiesCount) },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-white rounded-xl p-4 text-center shadow-sm border border-gray-100"
                >
                  <div className="text-2xl font-extrabold" style={{ color: primaryColor }}>
                    {stat.value}
                  </div>
                  <div className="text-xs text-gray-500 mt-1">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ─── AMENITIES ────────────────────────────────────────────────── */}
      {amenities.length > 0 && (
        <section id="amenities" className="py-16 md:py-20 px-4 bg-white scroll-mt-16">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900">Tiện ích khách sạn</h2>
              <p className="text-gray-500 mt-2">
                Trải nghiệm dịch vụ hoàn hảo cho kỳ nghỉ của bạn
              </p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
              {amenities.map((amenity) => {
                const Icon = AMENITY_ICONS[amenity] || CheckCircle;
                return (
                  <div
                    key={amenity}
                    className="flex flex-col items-center gap-3 p-5 rounded-2xl border border-gray-100 hover:border-gray-200 hover:shadow-lg transition-all group cursor-default"
                  >
                    <div
                      className="w-12 h-12 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform"
                      style={{ background: `${primaryColor}10` }}
                    >
                      <Icon className="w-6 h-6" style={{ color: primaryColor }} />
                    </div>
                    <span className="text-sm font-semibold text-gray-700 text-center">{amenity}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ─── PROMOTIONS ───────────────────────────────────────────────── */}
      {promotions.length > 0 && (
        <section
          id="promotions"
          className="py-16 md:py-20 px-4 scroll-mt-16"
          style={{ background: `${primaryColor}06` }}
        >
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-12">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-semibold mb-4">
                <Sparkles className="w-3.5 h-3.5" />
                Ưu đãi đặc biệt
              </div>
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900">
                Chương trình khuyến mãi
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {promotions.map((promo, i) => (
                <div
                  key={i}
                  className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 hover:shadow-md transition-all"
                >
                  <div className="flex items-start justify-between mb-3">
                    <h3 className="text-lg font-bold text-gray-900 flex-1">{promo.title}</h3>
                    {promo.discount && (
                      <span
                        className="px-3 py-1 rounded-full text-white text-sm font-bold shrink-0 ml-3"
                        style={{ background: accentColor }}
                      >
                        -{promo.discount}%
                      </span>
                    )}
                  </div>
                  {promo.description && (
                    <p className="text-gray-600 text-sm mb-3 leading-relaxed">
                      {promo.description}
                    </p>
                  )}
                  {promo.validUntil && !Number.isNaN(Date.parse(promo.validUntil)) && (
                    <div className="flex items-center gap-1.5 text-xs text-gray-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Đến hết {format(new Date(promo.validUntil), 'dd/MM/yyyy')}</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ─── CONTACT ──────────────────────────────────────────────────── */}
      <section id="contact" className="py-16 md:py-20 px-4 bg-gray-900 text-white scroll-mt-16">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-2xl md:text-3xl font-bold mb-3">Liên hệ</h2>
          <p className="text-gray-400 mb-10 text-sm">
            Đội ngũ nhân viên luôn sẵn sàng hỗ trợ bạn
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {contactPhone && (
              <div className="bg-gray-800/50 rounded-2xl p-6 border border-gray-700/50 hover:border-gray-600 transition-colors">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3"
                  style={{ background: `${primaryColor}30` }}
                >
                  <Phone className="w-5 h-5" style={{ color: primaryColor }} />
                </div>
                <p className="text-sm text-gray-300">{contactPhone}</p>
              </div>
            )}
            {contactEmail && (
              <div className="bg-gray-800/50 rounded-2xl p-6 border border-gray-700/50 hover:border-gray-600 transition-colors">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3"
                  style={{ background: `${primaryColor}30` }}
                >
                  <Mail className="w-5 h-5" style={{ color: primaryColor }} />
                </div>
                <p className="text-sm text-gray-300">{contactEmail}</p>
              </div>
            )}
            {contactAddress && (
              <div className="bg-gray-800/50 rounded-2xl p-6 border border-gray-700/50 hover:border-gray-600 transition-colors">
                <div
                  className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3"
                  style={{ background: `${primaryColor}30` }}
                >
                  <MapPin className="w-5 h-5" style={{ color: primaryColor }} />
                </div>
                <p className="text-sm text-gray-300">{contactAddress}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ─── FOOTER ───────────────────────────────────────────────────── */}
      <footer className="bg-gray-950 text-gray-500 py-8 px-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <div
              className="w-6 h-6 rounded flex items-center justify-center text-white text-xs font-bold"
              style={{ background: primaryColor }}
            >
              {hotelName.charAt(0)}
            </div>
            <span className="text-sm">© {new Date().getFullYear()} {hotelName}</span>
          </div>
          <div className="flex items-center gap-6 text-xs">
            <span>Powered by HTsys PMS</span>
          </div>
        </div>
      </footer>

      {/* ─── BOOKING MODAL ────────────────────────────────────────────── */}
      {bookingRoom && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setBookingRoom(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="sticky top-0 bg-white border-b border-gray-100 px-6 py-4 rounded-t-2xl flex items-center justify-between z-10">
              <h3 className="text-lg font-bold text-gray-900">Đặt phòng</h3>
              <button
                onClick={() => setBookingRoom(null)}
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Booking summary */}
              <div className="bg-gray-50 rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Phòng</span>
                  <span className="font-semibold text-gray-900">{bookingRoom.name}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Nhận phòng</span>
                  <span className="font-medium text-gray-700">
                    {displayKey(checkIn)}
                  </span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-gray-500">Trả phòng</span>
                  <span className="font-medium text-gray-700">
                    {displayKey(checkOut)} ({nights} đêm)
                  </span>
                </div>
                <div className="border-t border-gray-200 pt-2 mt-2 flex justify-between">
                  <span className="font-semibold text-gray-900">Tổng cộng</span>
                  <span className="text-lg font-extrabold" style={{ color: primaryColor }}>
                    {(
                      (bookingRoom.ratePlans?.[0]?.basePrice ?? bookingRoom.basePrice ?? 0) *
                      nights
                    ).toLocaleString('vi-VN')}
                    đ
                  </span>
                </div>
              </div>

              {/* Form */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Họ và tên <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Nguyễn Văn A"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:border-transparent transition-shadow"
                    style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Số điện thoại <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    placeholder="0912 345 678"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:border-transparent transition-shadow"
                    style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Email (tuỳ chọn)
                  </label>
                  <input
                    type="email"
                    placeholder="email@example.com"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:border-transparent transition-shadow"
                    style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 mb-1">
                    Ghi chú (tuỳ chọn)
                  </label>
                  <textarea
                    placeholder="Yêu cầu đặc biệt..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    rows={2}
                    className="w-full border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:border-transparent resize-none transition-shadow"
                    style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                  />
                </div>
              </div>

              {/* Error */}
              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl px-4 py-3">
                  {formError}
                </div>
              )}

              {/* Submit */}
              <button
                onClick={submitBooking}
                disabled={booking || !guestName.trim() || !guestPhone.trim()}
                className="w-full py-3 rounded-xl text-white font-bold text-sm transition-all hover:shadow-lg hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                style={{ background: primaryColor }}
              >
                {booking ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Đang xử lý...
                  </>
                ) : (
                  'Xác nhận đặt phòng'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── SUCCESS MODAL ────────────────────────────────────────────── */}
      {bookingResult && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8 text-center space-y-5">
            <div className="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle className="w-8 h-8 text-emerald-600" />
            </div>

            <div>
              <h3 className="text-xl font-bold text-gray-900 mb-1">Đặt phòng thành công!</h3>
              <p className="text-gray-500 text-sm">
                Chúng tôi sẽ liên hệ với bạn để xác nhận
              </p>
            </div>

            <div className="bg-gray-50 rounded-xl p-4 border border-gray-100">
              <p className="text-xs text-gray-500 mb-1">Mã đặt phòng</p>
              <div className="flex items-center justify-center gap-2">
                <p className="text-2xl font-extrabold tracking-wider" style={{ color: primaryColor }}>
                  {bookingResult.bookingCode}
                </p>
                <button
                  onClick={copyBookingCode}
                  className="p-1.5 rounded-lg hover:bg-gray-200 transition-colors"
                  title="Sao chép mã"
                >
                  {copied ? (
                    <CheckCircle className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <Copy className="w-4 h-4 text-gray-400" />
                  )}
                </button>
              </div>
              {copied && (
                <p className="text-xs text-emerald-600 mt-1">Đã sao chép!</p>
              )}
            </div>

            <button
              onClick={() => {
                setBookingResult(null);
                setCopied(false);
              }}
              className="w-full py-3 rounded-xl text-white font-bold text-sm transition-all hover:shadow-lg"
              style={{ background: primaryColor }}
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
