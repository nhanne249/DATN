'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { authService, AuthResponse, isTwoFactorChallenge } from '@/features/auth/services/auth.service';
import { useAuthStore } from '@/store/use-auth-store';
import { getDefaultPathForRole } from '@/lib/route-access';
import { loadMyPermissions } from '@/lib/permissions';
import { getQueryClient } from '@/lib/query-client';
import { getErrorMessage } from '@/lib/errors';
import { toast } from 'sonner';

const Spinner = () => (
  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
  </svg>
);

export default function LoginPage() {
  const router = useRouter();
  const { user, hasHydrated, allowedModules, setSession } = useAuthStore();
  const [hotelSlug, setHotelSlug] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // 2FA step
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  // Set while this page is completing a login, so the "already logged in" redirect below
  // doesn't fire before permissions are loaded (which caused a second /permissions/me fetch).
  const loggingInRef = useRef(false);

  useEffect(() => {
    if (!hasHydrated || loggingInRef.current) return;
    if (user) {
      router.replace(getDefaultPathForRole(user?.role, allowedModules));
    }
  }, [hasHydrated, user, allowedModules, router]);

  /** Store the session, load permissions once, then redirect once. */
  const completeLogin = async (payload: AuthResponse) => {
    if (!payload?.user) {
      throw new Error('Phản hồi đăng nhập không hợp lệ');
    }
    loggingInRef.current = true;
    try {
      // Never show cached data from a previous session to the new user.
      getQueryClient().clear();
      // refreshToken is stored in an httpOnly cookie by the backend
      setSession(payload.user);

      const role = payload.user.role;
      // Admins have full access (setSession already marks them as loaded).
      const modules = role === 'admin' ? null : await loadMyPermissions();

      toast.success('Đăng nhập thành công');
      router.replace(getDefaultPathForRole(role, modules));
    } catch (error) {
      loggingInRef.current = false;
      throw error;
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!hotelSlug.trim() || !username.trim() || !password.trim()) {
      toast.error('Vui lòng điền đầy đủ thông tin đăng nhập');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await authService.login({
        hotelSlug: hotelSlug.trim().toLowerCase(),
        username: username.trim(),
        password,
      });
      const payload = response.data;

      if (isTwoFactorChallenge(payload)) {
        // No cookies yet — ask for the authenticator code.
        setChallengeToken(payload.challengeToken);
        setOtpCode('');
        return;
      }

      await completeLogin(payload);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Đăng nhập thất bại'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyCode = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!challengeToken) return;
    if (!/^\d{6}$/.test(otpCode)) {
      toast.error('Vui lòng nhập mã xác thực gồm 6 chữ số');
      return;
    }

    try {
      setIsSubmitting(true);
      const response = await authService.loginWithTwoFactor({ challengeToken, code: otpCode });
      await completeLogin(response.data);
    } catch (error: unknown) {
      toast.error(getErrorMessage(error, 'Mã xác thực không đúng hoặc đã hết hạn'));
      setOtpCode('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const backToCredentials = () => {
    setChallengeToken(null);
    setOtpCode('');
    setPassword('');
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center bg-[#F8FAFC] p-6">
      {/* Subtle architectural navy top accent */}
      <div className="fixed inset-x-0 top-0 h-1.5 bg-[#1E3A8A]" />

      <Card className="w-full max-w-md relative z-10 border border-slate-200/90 bg-white shadow-xl shadow-slate-200/60 rounded-2xl overflow-hidden">
        <CardHeader className="space-y-3 pb-6 pt-8 text-center">
          <div className="w-14 h-14 mx-auto bg-[#1E3A8A] rounded-xl flex items-center justify-center shadow-md shadow-[#1E3A8A]/20 mb-1">
            <span className="text-xl font-bold tracking-tight text-white">HT</span>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#1E3A8A]">
              HotelPro / HTsys PMS
            </p>
            <CardTitle className="text-2xl font-bold tracking-tight text-slate-900">
              {challengeToken ? 'Xác thực 2 bước' : 'Đăng nhập hệ thống'}
            </CardTitle>
          </div>
          <CardDescription className="text-slate-500 text-sm">
            {challengeToken
              ? 'Nhập mã 6 chữ số từ ứng dụng xác thực của bạn'
              : 'Cổng quản trị vận hành khách sạn toàn diện'}
          </CardDescription>
        </CardHeader>
        <CardContent className="px-7">
          {challengeToken ? (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5 block" htmlFor="otpCode">
                  Mã xác thực
                </label>
                <Input
                  id="otpCode"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  className="h-12 text-center text-xl tracking-[0.5em] font-mono border-slate-300 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#1E3A8A] focus:ring-[#1E3A8A]/20 transition-all duration-200"
                />
              </div>

              <Button
                type="submit"
                className="w-full h-11 cursor-pointer bg-[#1E3A8A] hover:bg-[#172554] text-white font-semibold rounded-lg shadow-sm transition-colors duration-200"
                disabled={isSubmitting || otpCode.length !== 6}
              >
                <span className="relative flex items-center justify-center gap-2">
                  {isSubmitting ? (<><Spinner />Đang xác thực...</>) : 'Xác nhận'}
                </span>
              </Button>
              <button
                type="button"
                onClick={backToCredentials}
                className="w-full cursor-pointer text-sm text-slate-500 hover:text-slate-900 transition-colors"
                disabled={isSubmitting}
              >
                Quay lại đăng nhập
              </button>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5 block" htmlFor="hotelSlug">
                  Tên định danh khách sạn
                </label>
                <Input
                  id="hotelSlug"
                  value={hotelSlug}
                  onChange={(e) => setHotelSlug(e.target.value)}
                  placeholder="phuong-nam"
                  autoComplete="organization"
                  className="h-11 border-slate-300 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#1E3A8A] focus:ring-[#1E3A8A]/20 transition-all duration-200"
                />
                <p className="text-slate-500 text-xs mt-1.5">
                  Định danh cơ sở (chữ thường, số, dấu gạch ngang). Super Admin dùng <span className="font-mono font-medium text-slate-700">admin</span>.
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5 block" htmlFor="username">
                  Tên đăng nhập
                </label>
                <Input
                  id="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  className="h-11 border-slate-300 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#1E3A8A] focus:ring-[#1E3A8A]/20 transition-all duration-200"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5 block" htmlFor="password">
                  Mật khẩu
                </label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu của bạn"
                  autoComplete="current-password"
                  className="h-11 border-slate-300 bg-slate-50/70 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#1E3A8A] focus:ring-[#1E3A8A]/20 transition-all duration-200"
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-11 cursor-pointer bg-[#1E3A8A] hover:bg-[#172554] text-white font-semibold rounded-lg shadow-sm transition-colors duration-200"
              disabled={isSubmitting}
            >
              <span className="relative flex items-center justify-center gap-2">
                {isSubmitting ? (<><Spinner />Đang xử lý...</>) : 'Đăng nhập'}
              </span>
            </Button>
          </form>
          )}
        </CardContent>
        <CardFooter className="flex flex-col items-center justify-center pb-7 pt-3">
          <p className="text-slate-500 text-sm">
            Chưa có tài khoản khách sạn?{' '}
            <Link href="/register" className="text-[#1E3A8A] font-semibold hover:underline">
              Đăng ký ngay
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
