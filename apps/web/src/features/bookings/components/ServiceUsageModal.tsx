'use client';

import { useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select as UISelect, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useBookingMutation } from '../hooks/use-bookings';
import { useServices } from '../hooks/use-services';
import { toNumber, formatMoney } from '@/lib/format';

interface ServiceUsageModalProps {
  isOpen: boolean;
  onClose: () => void;
  booking: any;
  propertyId: string;
}

export function ServiceUsageModal({ isOpen, onClose, booking, propertyId }: ServiceUsageModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="bg-white border-gray-200 text-gray-900 sm:max-w-[450px]">
        {/* Mounted only while open, so every opening starts from an empty form */}
        <ServiceUsageForm booking={booking} propertyId={propertyId} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function ServiceUsageForm({ onClose, booking, propertyId }: Omit<ServiceUsageModalProps, 'isOpen'>) {
  const { addServiceUsage } = useBookingMutation();
  const { data: servicesData } = useServices(propertyId);
  // decimals may arrive as strings — coerce prices once here
  const availableServices = useMemo(
    () =>
      (Array.isArray(servicesData) ? servicesData : [])
        .filter((x: any) => x.isActive !== false)
        .map((x: any) => ({ ...x, price: toNumber(x.price) })),
    [servicesData],
  );
  const [serviceForm, setServiceForm] = useState({ serviceId: '', quantity: 1, amount: 0 });

  const handleServiceSelect = (serviceId: string) => {
    const s = availableServices.find(x => x.id === serviceId);
    if (s) {
      setServiceForm(prev => ({ ...prev, serviceId, amount: s.price * prev.quantity }));
    }
  };

  const handleQuantityChange = (q: number) => {
    const qty = Math.max(1, q);
    const s = availableServices.find(x => x.id === serviceForm.serviceId);
    if (s) {
      setServiceForm(prev => ({ ...prev, quantity: qty, amount: s.price * qty }));
    } else {
      setServiceForm(prev => ({ ...prev, quantity: qty }));
    }
  };

  const handleAddService = async () => {
    if (!serviceForm.serviceId || !booking) return;
    try {
      const s = availableServices.find(x => x.id === serviceForm.serviceId);
      await addServiceUsage({
        bookingId: booking.id,
        // by id: service names are not unique
        data: {
          serviceId: serviceForm.serviceId,
          quantity: serviceForm.quantity,
          priceAtBooking: toNumber(s?.price),
        }
      });
      onClose();
    } catch {
      // toast handled in hook
    }
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>Thêm Dịch vụ / Phụ thu</DialogTitle>
        </DialogHeader>
        <div className="py-4 space-y-4">
          <div className="bg-gray-50 border border-gray-200 p-3 rounded-lg flex justify-between items-center">
            <div>
              <span className="text-xs text-gray-400 block uppercase">Đặt phòng</span>
              <span className="font-bold text-gray-900">{booking?.bookingCode || booking?.code}</span>
            </div>
            <div className="text-right">
              <span className="text-xs text-gray-400 block uppercase">Khách hàng</span>
              <span className="font-medium text-gray-900">{booking?.guest?.name || booking?.guest?.fullName || 'Walk-in'}</span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-gray-500">Chọn Dịch vụ <span className="text-rose-500">*</span></label>
            <UISelect value={serviceForm.serviceId} onValueChange={handleServiceSelect}>
              <SelectTrigger className="w-full bg-gray-50 border-gray-200 text-gray-700">
                <SelectValue placeholder="Chọn dịch vụ/phụ thu..." />
              </SelectTrigger>
              <SelectContent className="bg-gray-50 border-gray-200 text-gray-800">
                {availableServices.map(s => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} - {formatMoney(s.price)}₫/lần
                  </SelectItem>
                ))}
              </SelectContent>
            </UISelect>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-gray-500">Số lượng <span className="text-rose-500">*</span></label>
              <Input
                type="number"
                min="1"
                value={serviceForm.quantity}
                onChange={(e) => handleQuantityChange(parseInt(e.target.value) || 1)}
                className="bg-gray-50 border-gray-200 text-gray-800"
              />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-gray-500">Thành tiền (VND)</label>
              <Input
                readOnly
                value={formatMoney(serviceForm.amount)}
                className="bg-gray-50 border-gray-200 font-bold text-emerald-400 cursor-not-allowed opacity-80"
              />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="border-gray-200 text-gray-600 hover:bg-gray-100" onClick={onClose}>Hủy</Button>
          <Button className="bg-blue-600 hover:bg-blue-700 text-white" disabled={!serviceForm.serviceId} onClick={handleAddService}>
            Lưu Dịch Vụ
          </Button>
        </DialogFooter>
    </>
  );
}
