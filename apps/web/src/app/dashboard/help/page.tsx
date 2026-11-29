'use client';

import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { useAuthStore } from '@/store/use-auth-store';
import { useHelpFaqs, usePortalMutation } from '@/features/portal/hooks/use-portal';
import { toast } from 'sonner';

interface GuideSection {
  id: 'onboarding' | 'operations' | 'integrations' | 'release-notes';
  title: string;
  summary: string;
  steps: string[];
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'onboarding',
    title: 'Onboarding',
    summary: 'Checklist 7 bước setup hệ thống cho property mới.',
    steps: [
      '1. Kiểm tra thông tin cơ sở trong Cài đặt > Cơ sở lưu trú.',
      '2. Thiết lập Hạng phòng (Room Types) và danh sách phòng vật lý.',
      '3. Cấu hình Giá linh hoạt & chính sách ngày lễ/cuối tuần.',
      '4. Kết nối kênh OTA trong Channel Manager > Danh sách kênh và map hạng phòng.',
      '5. Tạo tài khoản nhân viên & gán vai trò (Lễ tân, Buồng phòng, Quản lý).',
      '6. Thiết lập danh mục chi phí định kỳ và quy trình hóa đơn điện tử.',
      '7. Bật xác thực 2 lớp (2FA) tại trang Tài khoản cá nhân.',
    ],
  },
  {
    id: 'operations',
    title: 'Operations playbook',
    summary: 'Quy trình xử lý check-in, check-out, cleaning và incident.',
    steps: [
      'Check-in: Xác nhận thông tin khách, kiểm tra tiền cọc/thanh toán và nhận phòng trên Lịch phòng.',
      'Trong lưu trú: Ghi nhận dịch vụ phát sinh và chi phí phòng trực tiếp vào booking.',
      'Check-out: Đối soát công nợ, xuất hóa đơn điện tử và chuyển trạng thái phòng sang Chờ dọn.',
      'Buồng phòng & Sự cố: Cập nhật trạng thái dọn phòng hoặc tạo ticket bảo trì ngay khi phát hiện hỏng hóc.',
    ],
  },
  {
    id: 'integrations',
    title: 'API & Integrations',
    summary: 'Hướng dẫn mapping webhooks, retries và monitoring logs.',
    steps: [
      'Kết nối Channex: Nhập API key và property token hợp lệ trong Channel Manager > Danh sách kênh.',
      'Mapping phòng: Đảm bảo mỗi Room Type và Rate Plan đều được gắn đúng mã trên OTA.',
      'Xử lý lỗi đồng bộ: Theo dõi Channel Manager > Lịch sử đồng bộ để xem chi tiết lỗi và bấm Khởi tạo sync lại.',
      'Hạn chế OTA & Phân bổ: Thiết lập rule Minimum Stay / Stop Sell và tỷ trọng kênh kịp thời.',
    ],
  },
  {
    id: 'release-notes',
    title: 'Release notes',
    summary: 'Theo dõi thay đổi tính năng mới và hướng dẫn vận hành.',
    steps: [
      'Lịch tháng tương tác: Hỗ trợ chuyển tháng trước/sau và xuất CSV công suất theo ngày.',
      'Channel Manager: Quản lý mẫu phản hồi tin nhắn/đánh giá, quy tắc phân bổ và giá linh hoạt theo từng hạng phòng.',
      'Tài chính & HĐĐT: Hỗ trợ tạm dừng/chỉnh sửa chi phí định kỳ và phát hành nháp hóa đơn điện tử.',
      'Bảo mật tài khoản: Đồng bộ trạng thái 2FA tức thì và thu hồi toàn bộ phiên đăng nhập khi cần.',
    ],
  },
];

const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export default function HelpPage() {
  const { activePropertyId } = useAuthStore();
  const propertyId = activePropertyId || process.env.NEXT_PUBLIC_DEFAULT_PROPERTY_ID || '';
  const { data, isLoading } = useHelpFaqs(propertyId);
  const faqs = useMemo(() => data?.faqs || [], [data?.faqs]);
  const { trackHelpSearch, trackGuideOpen } = usePortalMutation(propertyId);

  const [query, setQuery] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeGuideId, setActiveGuideId] = useState<GuideSection['id']>('onboarding');

  const filteredFaqs = useMemo(() => {
    const normalized = normalizeText(query);
    if (!normalized) return faqs;
    return faqs.filter(
      (faq) =>
        normalizeText(faq.question).includes(normalized) ||
        normalizeText(faq.answer).includes(normalized),
    );
  }, [faqs, query]);

  const activeGuide =
    GUIDE_SECTIONS.find((section) => section.id === activeGuideId) || GUIDE_SECTIONS[0];

  const handleSearch = () => {
    if (!query.trim()) {
      toast.info('Đang hiển thị toàn bộ câu hỏi thường gặp');
      return;
    }

    if (propertyId) {
      trackHelpSearch.mutate({
        propertyId,
        query: query.trim(),
      });
    }
  };

  const openGuideModal = (sectionId: GuideSection['id'], topicLabel?: string) => {
    setActiveGuideId(sectionId);
    setGuideOpen(true);
    if (propertyId) {
      trackGuideOpen.mutate({
        propertyId,
        topic: topicLabel || sectionId,
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Trợ giúp và hỗ trợ</h1>
          <p className="mt-1 text-sm text-gray-500">
            Trung tâm tài liệu, FAQ và hướng dẫn thao tác nhanh trong PMS.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge className="bg-amber-500/20 text-amber-700">
            Sync errors: {data?.liveStats.failedSyncCount || 0}
          </Badge>
          <Badge className="bg-blue-600/20 text-blue-700">
            Pending bookings: {data?.liveStats.pendingBookings || 0}
          </Badge>
        </div>
      </div>

      <Card className="border-gray-200 bg-gray-50">
        <CardHeader className="pb-3">
          <CardTitle className="text-base text-gray-800">Tìm nhanh tài liệu</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Input
              placeholder="Nhập từ khóa: OTA, booking, invoice..."
              className="h-10 max-w-xl border-gray-300 bg-white text-gray-700"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSearch();
              }}
            />
            <Button
              className="bg-blue-600 hover:bg-blue-700 text-white"
              onClick={handleSearch}
              disabled={trackHelpSearch.isPending}
            >
              {trackHelpSearch.isPending ? 'Đang tìm...' : 'Tìm kiếm'}
            </Button>
            {query ? (
              <Button
                variant="outline"
                className="border-gray-300 bg-white text-gray-600"
                onClick={() => setQuery('')}
              >
                Xóa lọc
              </Button>
            ) : null}
            <Button
              variant="outline"
              className="border-gray-300 bg-white text-gray-700"
              onClick={() => openGuideModal('onboarding', query.trim() || 'Quick start guide')}
              disabled={trackGuideOpen.isPending}
            >
              {trackGuideOpen.isPending ? 'Đang mở...' : 'Mở guide nhanh'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {GUIDE_SECTIONS.map((section) => (
          <Card
            key={section.id}
            role="button"
            tabIndex={0}
            onClick={() => openGuideModal(section.id, section.title)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openGuideModal(section.id, section.title);
              }
            }}
            className="cursor-pointer border-gray-200 bg-gray-50 transition hover:border-blue-400 hover:bg-white"
          >
            <CardHeader>
              <CardTitle className="text-sm text-gray-900">{section.title}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-gray-500">
              <p>{section.summary}</p>
              <p className="mt-2 text-xs font-medium text-blue-600">Xem hướng dẫn →</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-gray-200 bg-gray-50">
        <CardHeader>
          <CardTitle className="text-base text-gray-800">
            Câu hỏi thường gặp ({filteredFaqs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            <div className="rounded-lg border border-gray-200 bg-white/70 p-3 text-sm text-gray-500">
              Đang tải FAQ từ API...
            </div>
          ) : filteredFaqs.length === 0 ? (
            <div className="rounded-lg border border-gray-200 bg-white/70 p-4 text-sm text-gray-500">
              Không tìm thấy câu hỏi phù hợp với từ khóa &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredFaqs.map((faq) => (
              <div key={faq.question} className="rounded-lg border border-gray-200 bg-white/70 p-3">
                <h3 className="text-sm font-medium text-gray-900">{faq.question}</h3>
                <p className="mt-1 text-sm text-gray-500">{faq.answer}</p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-2xl bg-gray-50 border-gray-200 text-gray-900">
          <DialogHeader>
            <DialogTitle className="text-gray-900">Hướng dẫn nhanh PMS</DialogTitle>
          </DialogHeader>

          <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
            {GUIDE_SECTIONS.map((section) => (
              <Button
                key={section.id}
                type="button"
                size="sm"
                variant={activeGuide.id === section.id ? 'default' : 'outline'}
                className={
                  activeGuide.id === section.id
                    ? 'bg-blue-600 hover:bg-blue-700 text-white'
                    : 'border-gray-300 bg-white text-gray-700'
                }
                onClick={() => setActiveGuideId(section.id)}
              >
                {section.title}
              </Button>
            ))}
          </div>

          <div className="space-y-3 py-2">
            <div>
              <h3 className="text-base font-semibold text-gray-900">{activeGuide.title}</h3>
              <p className="text-sm text-gray-500">{activeGuide.summary}</p>
            </div>
            <ul className="space-y-2 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-700">
              {activeGuide.steps.map((step) => (
                <li key={step} className="leading-relaxed">
                  {step}
                </li>
              ))}
            </ul>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setGuideOpen(false)}>
              Đóng
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
