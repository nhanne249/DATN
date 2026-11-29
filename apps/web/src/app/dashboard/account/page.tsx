'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAccountSummary, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { useAuthStore } from '@/store/use-auth-store';
import { toast } from 'sonner';
import axiosInstance from '@/lib/axios';
import Image from 'next/image';

export default function AccountPage() {
  const queryClient = useQueryClient();
  const { activePropertyId, user: authUser } = useAuthStore();
  const propertyId =
    activePropertyId || authUser?.propertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';

  const { data: propertyData } = useQuery({
    queryKey: ['property', propertyId],
    queryFn: () => axiosInstance.get<{ id: string; name?: string }>(`/properties/${propertyId}`).then((res) => res.data),
    enabled: !!propertyId,
    retry: false,
  });

  const { data, isLoading } = useAccountSummary();
  const user = data?.user;
  const security = data?.security;
  const { updateAccountProfile, updateAccountPassword, logoutAllSessions } = usePortalMutation();
  const [profileDraft, setProfileDraft] = useState<{
    name?: string;
    phone?: string;
    email?: string;
  }>({});
  const [password, setPassword] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  // 2FA state
  const [twoFAOverride, setTwoFAOverride] = useState<boolean | null>(null);
  const [twoFADialog, setTwoFADialog] = useState<'setup' | 'disable' | null>(null);
  const [qrData, setQrData] = useState<{ qrDataUrl: string; secret: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [twoFALoading, setTwoFALoading] = useState(false);

  const isTwoFAEnabled = security?.twoFactorEnabled ?? twoFAOverride ?? false;
  const currentPropertyName =
    propertyData?.name || authUser?.propertyName || (propertyId ? propertyId : 'Chưa gán cơ sở');

  const handleSetup2FA = async () => {
    setTwoFALoading(true);
    try {
      const res = await axiosInstance.post('/auth/2fa/generate');
      setQrData(res.data?.data || res.data);
      setTotpCode('');
      setTwoFADialog('setup');
    } catch { toast.error('Không thể tạo mã QR'); }
    finally { setTwoFALoading(false); }
  };

  const handleEnable2FA = async () => {
    if (!totpCode) { toast.error('Nhập mã xác thực'); return; }
    setTwoFALoading(true);
    try {
      await axiosInstance.post('/auth/2fa/enable', { token: totpCode });
      toast.success('Đã bật xác thực 2 lớp');
      setTwoFAOverride(true);
      setTwoFADialog(null);
      await queryClient.invalidateQueries({ queryKey: ['portal', 'account', 'summary'] });
    } catch { toast.error('Mã không hợp lệ'); }
    finally { setTwoFALoading(false); }
  };

  const handleDisable2FA = async () => {
    if (!totpCode) { toast.error('Nhập mã xác thực để xác nhận'); return; }
    setTwoFALoading(true);
    try {
      await axiosInstance.post('/auth/2fa/disable', { token: totpCode });
      toast.success('Đã tắt xác thực 2 lớp');
      setTwoFAOverride(false);
      setTwoFADialog(null);
      await queryClient.invalidateQueries({ queryKey: ['portal', 'account', 'summary'] });
    } catch { toast.error('Mã không hợp lệ'); }
    finally { setTwoFALoading(false); }
  };

  const profile = {
    name: profileDraft.name ?? user?.name ?? '',
    phone: profileDraft.phone ?? user?.phone ?? '',
    email: profileDraft.email ?? user?.email ?? '',
  };

  const handleSaveProfile = () => {
    updateAccountProfile.mutate(profile);
  };

  const handleResetProfile = () => {
    setProfileDraft({});
  };

  const handleUpdatePassword = () => {
    if (!password.currentPassword || !password.newPassword || !password.confirmPassword) {
      toast.error('Vui lòng nhập đầy đủ thông tin mật khẩu');
      return;
    }

    if (password.newPassword !== password.confirmPassword) {
      toast.error('Mật khẩu mới không khớp');
      return;
    }

    updateAccountPassword.mutate({
      currentPassword: password.currentPassword,
      newPassword: password.newPassword,
    });
    setPassword({
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Tài khoản cá nhân</h1>
          <p className="mt-1 text-sm text-gray-500">
            Quản lý thông tin đăng nhập, bảo mật và tùy chỉnh thông báo.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className={isTwoFAEnabled ? 'bg-emerald-600/20 text-emerald-700' : 'bg-amber-500/20 text-amber-700'}>
            {isTwoFAEnabled ? '2FA: Đang bật' : '2FA: Chưa bật'}
          </Badge>
          <Badge className="bg-emerald-600/20 text-emerald-700">Role: {user?.role || 'loading'}</Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="border-gray-200 bg-gray-50">
          <CardHeader>
            <CardTitle className="text-base text-gray-800">Thông tin cơ bản</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-wide text-gray-400">Họ tên</label>
                <Input
                  value={profile.name}
                  className="border-gray-300 bg-white text-gray-700"
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, name: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-wide text-gray-400">Số điện thoại</label>
                <Input
                  value={profile.phone}
                  className="border-gray-300 bg-white text-gray-700"
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, phone: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-wide text-gray-400">Email</label>
                <Input
                  value={profile.email}
                  className="border-gray-300 bg-white text-gray-700"
                  onChange={(e) => setProfileDraft((prev) => ({ ...prev, email: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-wide text-gray-400">Cơ sở hiện tại</label>
                <Input
                  readOnly
                  value={currentPropertyName}
                  className="border-gray-300 bg-gray-100 text-gray-700 cursor-default"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                className="bg-blue-600 hover:bg-blue-700"
                onClick={handleSaveProfile}
                disabled={updateAccountProfile.isPending}
              >
                {updateAccountProfile.isPending ? 'Đang lưu...' : 'Lưu thay đổi'}
              </Button>
              <Button
                variant="outline"
                className="border-gray-300 bg-white text-gray-600"
                onClick={handleResetProfile}
              >
                Đặt lại
              </Button>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white/70 p-4">
              <h3 className="text-sm font-medium text-gray-900">Đổi mật khẩu</h3>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <Input
                  type="password"
                  placeholder="Mật khẩu hiện tại"
                  className="border-gray-300 bg-white text-gray-700"
                  value={password.currentPassword}
                  onChange={(e) =>
                    setPassword((prev) => ({ ...prev, currentPassword: e.target.value }))
                  }
                />
                <Input
                  type="password"
                  placeholder="Mật khẩu mới"
                  className="border-gray-300 bg-white text-gray-700"
                  value={password.newPassword}
                  onChange={(e) =>
                    setPassword((prev) => ({ ...prev, newPassword: e.target.value }))
                  }
                />
                <Input
                  type="password"
                  placeholder="Xác nhận mật khẩu mới"
                  className="border-gray-300 bg-white text-gray-700"
                  value={password.confirmPassword}
                  onChange={(e) =>
                    setPassword((prev) => ({ ...prev, confirmPassword: e.target.value }))
                  }
                />
              </div>
              <Button
                variant="outline"
                className="mt-3 border-gray-300 bg-white text-gray-600"
                onClick={handleUpdatePassword}
                disabled={updateAccountPassword.isPending}
              >
                {updateAccountPassword.isPending ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card className="border-gray-200 bg-gray-50">
          <CardHeader>
            <CardTitle className="text-base text-gray-800">Bảo mật và thiết bị</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-gray-600">
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-gray-900">Xác thực 2 lớp (2FA)</p>
                  <p className="mt-1 text-xs text-gray-500">
                    {isTwoFAEnabled
                      ? 'Đã bật — tài khoản được bảo vệ'
                      : 'Chưa bật — nên kích hoạt'}
                  </p>
                </div>
                {isTwoFAEnabled ? (
                  <Button size="sm" variant="outline" className="text-red-600 border-red-300" onClick={() => { setTotpCode(''); setTwoFADialog('disable'); }}>
                    Tắt 2FA
                  </Button>
                ) : (
                  <Button size="sm" onClick={handleSetup2FA} disabled={twoFALoading}>
                    {twoFALoading ? 'Đang xử lý...' : 'Bật 2FA'}
                  </Button>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <p className="font-medium text-gray-900">Session active</p>
              <p className="mt-1 text-xs text-gray-500">
                {security?.activeSessionsEstimate || 0} session đang hoạt động
              </p>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3">
              <p className="font-medium text-gray-900">Cảnh báo đăng nhập</p>
              <p className="mt-1 text-xs text-gray-500">
                IP gần nhất: {security?.lastKnownIp || 'N/A'}
              </p>
            </div>
            <Button
              variant="outline"
              className="w-full border-red-900/50 bg-red-950/20 text-red-600 hover:bg-red-950/40"
              onClick={() => logoutAllSessions.mutate()}
              disabled={logoutAllSessions.isPending}
            >
              {logoutAllSessions.isPending ? 'Đang xử lý...' : 'Đăng xuất tất cả thiết bị'}
            </Button>
          </CardContent>
        </Card>
      </div>
      {isLoading ? <p className="text-xs text-gray-400">Đang đồng bộ profile từ API...</p> : null}

      {/* 2FA Setup Dialog */}
      <Dialog open={twoFADialog === 'setup'} onOpenChange={() => setTwoFADialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Thiết lập xác thực 2 lớp</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 text-sm">
            <p className="text-gray-600">Quét mã QR bằng ứng dụng như <strong>Google Authenticator</strong> hoặc <strong>Authy</strong>.</p>
            {qrData && (
              <div className="flex justify-center">
                <Image src={qrData.qrDataUrl} alt="2FA QR Code" width={200} height={200} />
              </div>
            )}
            {qrData && (
              <p className="text-xs text-gray-400 text-center break-all">Mã thủ công: <code className="bg-gray-100 px-1 rounded">{qrData.secret}</code></p>
            )}
            <div>
              <label className="text-sm font-medium">Nhập mã xác thực (6 chữ số) *</label>
              <Input className="mt-1 text-center text-xl tracking-widest" maxLength={6} value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTwoFADialog(null)}>Huỷ</Button>
            <Button onClick={handleEnable2FA} disabled={twoFALoading || totpCode.length !== 6}>
              {twoFALoading ? 'Đang xác thực...' : 'Kích hoạt 2FA'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 2FA Disable Dialog */}
      <Dialog open={twoFADialog === 'disable'} onOpenChange={() => setTwoFADialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tắt xác thực 2 lớp</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-gray-600">Nhập mã từ ứng dụng authenticator để xác nhận tắt 2FA.</p>
            <Input className="text-center text-xl tracking-widest" maxLength={6} value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTwoFADialog(null)}>Huỷ</Button>
            <Button variant="destructive" onClick={handleDisable2FA} disabled={twoFALoading || totpCode.length !== 6}>
              {twoFALoading ? 'Đang xử lý...' : 'Xác nhận tắt 2FA'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
