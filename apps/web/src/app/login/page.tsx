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
    <div className="min-h-screen relative flex items-center justify-center bg-[#09090b] overflow-hidden p-6">
      {/* Background Effects */}
      <div className="absolute top-1/4 left-1/4 w-[500px] h-[500px] bg-purple-600/20 rounded-full mix-blend-screen filter blur-[128px] animate-pulse pointer-events-none" style={{ animationDuration: '4s' }}></div>
      <div className="absolute bottom-1/4 right-1/4 w-[500px] h-[500px] bg-blue-600/20 rounded-full mix-blend-screen filter blur-[128px] animate-pulse pointer-events-none" style={{ animationDuration: '6s' }}></div>

      <Card className="w-full max-w-md relative z-10 border border-white/10 bg-black/40 backdrop-blur-2xl shadow-[0_8px_32px_0_rgba(0,0,0,0.37)] rounded-2xl overflow-hidden group">
        <div className="absolute inset-0 bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none"></div>
        <CardHeader className="space-y-3 pb-6 text-center">
          <div className="w-16 h-16 mx-auto bg-gradient-to-tr from-blue-500 to-purple-500 rounded-full flex items-center justify-center p-[2px] shadow-lg shadow-purple-500/25 mb-2">
            <div className="w-full h-full bg-black/50 rounded-full backdrop-blur-sm flex items-center justify-center">
              <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
          </div>
          <CardTitle className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-white/70">
            {challengeToken ? 'Xác thực 2 bước' : 'Chào mừng trở lại'}
          </CardTitle>
          <CardDescription className="text-gray-500 text-sm font-medium">
            {challengeToken
              ? 'Nhập mã 6 chữ số từ ứng dụng xác thực của bạn'
              : 'Đăng nhập vào hệ thống quản lý khách sạn'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {challengeToken ? (
            <form onSubmit={handleVerifyCode} className="space-y-5">
              <div className="relative group/input">
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5 block" htmlFor="otpCode">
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
                  className="h-12 text-center text-xl tracking-[0.5em] font-mono border-gray-300/50 bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:border-purple-500/50 focus:ring-purple-500/20 transition-all duration-300"
                />
              </div>

              <Button
                type="submit"
                className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-semibold rounded-lg shadow-[0_0_20px_rgba(124,58,237,0.3)] transition-all duration-300"
                disabled={isSubmitting || otpCode.length !== 6}
              >
                <span className="relative flex items-center justify-center gap-2">
                  {isSubmitting ? (<><Spinner />Đang xác thực...</>) : 'Xác nhận'}
                </span>
              </Button>
              <button
                type="button"
                onClick={backToCredentials}
                className="w-full text-sm text-gray-400 hover:text-gray-200 transition-colors"
                disabled={isSubmitting}
              >
                Quay lại đăng nhập
              </button>
            </form>
          ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              <div className="relative group/input">
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5 block" htmlFor="hotelSlug">
                  Tên định danh khách sạn
                </label>
                <Input
                  id="hotelSlug"
                  value={hotelSlug}
                  onChange={(e) => setHotelSlug(e.target.value)}
                  placeholder="grand-hotel-hanoi"
                  autoComplete="organization"
                  className="h-12 border-gray-300/50 bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:border-purple-500/50 focus:ring-purple-500/20 transition-all duration-300"
                />
                <p className="text-gray-600 text-xs mt-1">
                  Định danh khách sạn (dùng chữ thường, số, dấu gạch ngang). Quản trị viên hệ thống dùng định danh <span className="font-mono text-gray-400">admin</span>.
                </p>
              </div>

              <div className="relative group/input">
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5 block" htmlFor="username">
                  Tên đăng nhập
                </label>
                <Input
                  id="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  autoComplete="username"
                  className="h-12 border-gray-300/50 bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:border-purple-500/50 focus:ring-purple-500/20 transition-all duration-300"
                />
              </div>

              <div className="relative group/input">
                <label className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1.5 block" htmlFor="password">
                  Mật khẩu
                </label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Nhập mật khẩu của bạn"
                  autoComplete="current-password"
                  className="h-12 border-gray-300/50 bg-gray-50 text-gray-900 placeholder:text-gray-400 focus:border-purple-500/50 focus:ring-purple-500/20 transition-all duration-300"
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full h-12 bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-semibold rounded-lg shadow-[0_0_20px_rgba(124,58,237,0.3)] hover:shadow-[0_0_25px_rgba(124,58,237,0.5)] transition-all duration-300 relative overflow-hidden"
              disabled={isSubmitting}
            >
              <div className="absolute inset-0 bg-white/20 translate-y-full hover:translate-y-0 transition-transform duration-300 ease-in-out"></div>
              <span className="relative flex items-center justify-center gap-2">
                {isSubmitting ? (<><Spinner />Đang xử lý...</>) : 'Đăng nhập'}
              </span>
            </Button>
          </form>
          )}
        </CardContent>
        <CardFooter className="flex flex-col items-center justify-center pb-8">
          <p className="text-gray-500 text-sm mt-4">
            Chưa có tài khoản khách sạn?{' '}
            <Link href="/register" className="text-purple-400 font-semibold hover:text-purple-300 transition-colors">
              Đăng ký ngay
            </Link>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
