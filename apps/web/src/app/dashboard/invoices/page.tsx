'use client';
import { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { format, differenceInCalendarDays } from 'date-fns';
import { FileText, Printer, CreditCard, Clock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/store/use-auth-store';
import { useBookings, useBooking } from '@/features/bookings/hooks/use-bookings';
import { getBookingBill } from '@/features/bookings/services/booking.service';
import { useProperty } from '@/features/settings/hooks/use-settings';
import { toNumber, formatMoney } from '@/lib/format';

export default function InvoicesPage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const { data: bookings = [], isLoading: loading } = useBookings(propertyId || '');
    const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
    const { data: selectedInvoice } = useBooking(selectedInvoiceId || '');
    const { data: property } = useProperty(propertyId || '');
    // Server totalAmount = rooms + services + minibar / laundry / rental: the lines below add up to it.
    const bill = getBookingBill(selectedInvoice);
    const nights = selectedInvoice
        ? Math.max(1, differenceInCalendarDays(new Date(selectedInvoice.checkOut), new Date(selectedInvoice.checkIn)))
        : 1;

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="p-6 max-w-[1600px] mx-auto flex flex-col md:flex-row gap-6 h-[calc(100vh-theme(spacing.16))]">
            {/* INVOICE LIST */}
            <div className="w-full md:w-1/3 lg:w-1/4 flex flex-col gap-4 overflow-hidden">
                <div>
                    <h1 className="text-2xl font-bold font-serif text-gray-900 flex items-center gap-2">
                        <FileText className="w-6 h-6 text-orange-400" /> Quản lý Hóa đơn
                    </h1>
                    <p className="text-gray-500 text-sm mt-1">Danh sách hóa đơn thanh toán từ Đặt phòng</p>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                    {loading ? (
                        <div className="text-center text-gray-400 py-10">Đang tải dữ liệu...</div>
                    ) : (
                        bookings.map(booking => (
                            <Card
                                key={booking.id}
                                className={`cursor-pointer transition-colors border-gray-200 ${selectedInvoice?.id === booking.id ? 'bg-gray-100 border-orange-500/50' : 'bg-white hover:bg-gray-50'}`}
                                onClick={() => setSelectedInvoiceId(booking.id)}
                            >
                                <CardContent className="p-4">
                                    <div className="flex justify-between items-start mb-2">
                                        <div className="font-bold text-gray-900 text-sm">HĐ: {booking.code}</div>
                                        <div className={`text-xs px-2 py-0.5 rounded-full ${booking.paymentStatus === 'PAID' ? 'bg-emerald-500/20 text-emerald-400' :
                                                booking.paymentStatus === 'PARTIAL' ? 'bg-blue-500/20 text-blue-400' : 'bg-orange-500/20 text-orange-400'
                                            }`}>
                                            {booking.paymentStatus === 'PAID' ? 'Đã thu' : booking.paymentStatus === 'PARTIAL' ? 'Thu 1 phần' : 'Chưa thu'}
                                        </div>
                                    </div>
                                    <div className="text-sm text-gray-600">Khách: {booking.guest?.name || 'Walk-in'}</div>
                                    <div className="text-xs text-gray-400 mt-1 flex justify-between items-center">
                                        <span>{format(new Date(booking.createdAt), 'dd/MM/yyyy')}</span>
                                        <span className="font-semibold text-gray-700">{formatMoney(booking.totalAmount)} đ</span>
                                    </div>
                                </CardContent>
                            </Card>
                        ))
                    )}
                </div>
            </div>

            {/* INVOICE DETAILS (PDF / PRINT VIEW) */}
            <div className="flex-1 bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
                {selectedInvoice ? (
                    <>
                        <div className="bg-gray-50 border-b border-gray-200 p-4 flex justify-between items-center no-print">
                            <h2 className="text-lg font-bold text-gray-900">Chi tiết Hóa đơn #{selectedInvoice.code}</h2>
                            <div className="flex gap-2">
                                <Button variant="outline" className="border-gray-300 text-gray-600 hover:bg-gray-100 hover:text-blue-700" onClick={handlePrint}>
                                    <Printer className="w-4 h-4 mr-2" /> In hóa đơn
                                </Button>
                            </div>
                        </div>

                        <div className="flex-1 overflow-y-auto p-8 custom-scrollbar bg-white text-zinc-900 print:p-0 print:overflow-visible mx-4 my-4 rounded-lg shadow-inner print:shadow-none print:m-0 id-print-container">
                            {/* Invoice Header */}
                            <div className="flex justify-between items-start border-b-2 border-zinc-200 pb-6 mb-6">
                                <div>
                                    <h1 className="text-3xl font-bold text-zinc-800 uppercase tracking-wider mb-2">HÓA ĐƠN</h1>
                                    <div className="text-sm text-gray-400">
                                        <div>Mã số: <strong>{selectedInvoice.code}</strong></div>
                                        <div>Ngày lập: {format(new Date(), 'dd/MM/yyyy HH:mm')}</div>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <h2 className="text-xl font-bold text-orange-600 mb-1">{property?.name || ''}</h2>
                                    <div className="text-sm text-gray-400">
                                        {property?.address && <div>{property.address}</div>}
                                        {property?.phone && <div>SĐT: {property.phone}</div>}
                                        {property?.email && <div>Email: {property.email}</div>}
                                    </div>
                                </div>
                            </div>

                            {/* Info Section */}
                            <div className="grid grid-cols-2 gap-8 mb-8">
                                <div>
                                    <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Thông tin Khách hàng</h3>
                                    <div className="bg-zinc-50 p-4 rounded-lg border border-zinc-100">
                                        <div className="font-bold text-lg text-zinc-800 mb-1">{selectedInvoice.guest?.name}</div>
                                        <div className="text-sm flex items-center gap-2 text-gray-400 mb-1"><CreditCard className="w-3 h-3" /> CCCD/CMND: {selectedInvoice.guest?.idNumber || 'Không có'}</div>
                                        <div className="text-sm flex items-center gap-2 text-gray-400 mb-1"><Clock className="w-3 h-3" /> SĐT: {selectedInvoice.guest?.phone || 'Không có'}</div>
                                    </div>
                                </div>
                                <div>
                                    <h3 className="text-xs font-bold uppercase text-gray-500 mb-2">Chi tiết Lưu trú</h3>
                                    <div className="bg-zinc-50 p-4 rounded-lg border border-zinc-100 text-sm space-y-2">
                                        <div className="flex justify-between">
                                            <span className="text-gray-400">Nhận phòng:</span>
                                            <strong className="text-zinc-800">{format(new Date(selectedInvoice.checkIn), 'dd/MM/yyyy HH:mm')}</strong>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-gray-400">Trả phòng:</span>
                                            <strong className="text-zinc-800">{format(new Date(selectedInvoice.checkOut), 'dd/MM/yyyy HH:mm')}</strong>
                                        </div>
                                        <div className="flex justify-between">
                                            <span className="text-gray-400">Số lượng:</span>
                                            <strong className="text-zinc-800">{selectedInvoice.adults} người lớn, {selectedInvoice.children} trẻ em</strong>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Room Charges Table */}
                            <h3 className="text-sm font-bold uppercase text-zinc-800 mb-3 border-b pb-2">1. Chi phí Tiền phòng</h3>
                            <table className="w-full mb-8 text-sm">
                                <thead className="bg-zinc-100 text-gray-400">
                                    <tr>
                                        <th className="py-2 px-3 text-left rounded-tl-lg">Phòng</th>
                                        <th className="py-2 px-3 text-center">Số ngày</th>
                                        <th className="py-2 px-3 text-right">Đơn giá/ngày</th>
                                        <th className="py-2 px-3 text-right rounded-tr-lg">Thành tiền (VND)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(selectedInvoice?.bookingRooms?.length ?? 0) > 0 ? selectedInvoice.bookingRooms?.map((br: any) => (
                                        <tr key={br.id} className="border-b border-zinc-100">
                                            <td className="py-3 px-3">
                                                <div className="font-bold text-zinc-800">{br.room?.roomNumber || br.room?.name || 'Chưa gán phòng'}</div>
                                                <div className="text-xs text-gray-400">{br.roomType?.name}</div>
                                            </td>
                                            <td className="py-3 px-3 text-center">{nights} đêm</td>
                                            <td className="py-3 px-3 text-right">{formatMoney(br.price)}</td>
                                            <td className="py-3 px-3 text-right font-semibold text-zinc-800">{formatMoney(toNumber(br.price) * nights)}</td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td className="py-3 px-3">Tiền phòng (chưa gán phòng)</td>
                                            <td className="py-3 px-3 text-center">{nights} đêm</td>
                                            <td className="py-3 px-3 text-right">{formatMoney(bill.roomCharge / nights)}</td>
                                            <td className="py-3 px-3 text-right font-semibold">{formatMoney(bill.roomCharge)}</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>

                            {/* Service Charges Table */}
                            <h3 className="text-sm font-bold uppercase text-zinc-800 mb-3 border-b pb-2">2. Chi phí Dịch vụ Bổ sung</h3>
                            <table className="w-full mb-8 text-sm">
                                <thead className="bg-zinc-100 text-gray-400">
                                    <tr>
                                        <th className="py-2 px-3 text-left rounded-tl-lg">Tên dịch vụ</th>
                                        <th className="py-2 px-3 text-center">SL</th>
                                        <th className="py-2 px-3 text-right">Đơn giá</th>
                                        <th className="py-2 px-3 text-right rounded-tr-lg">Thành tiền (VND)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {selectedInvoice.serviceUsages?.map((usage: any) => (
                                        <tr key={usage.id} className="border-b border-zinc-100">
                                            <td className="py-3 px-3 font-medium text-zinc-800">{usage.service?.name}</td>
                                            <td className="py-3 px-3 text-center">{usage.quantity}</td>
                                            <td className="py-3 px-3 text-right">{formatMoney(usage.unitPrice)}</td>
                                            <td className="py-3 px-3 text-right font-semibold text-zinc-800">{formatMoney(usage.amount)}</td>
                                        </tr>
                                    ))}
                                    {/* Minibar / laundry / rental charges billed on the booking (included in the total) */}
                                    {bill.extraLines.map((line) => (
                                        <tr key={line.key} className="border-b border-zinc-100">
                                            <td className="py-3 px-3 font-medium text-zinc-800">{line.label}</td>
                                            <td className="py-3 px-3 text-center">—</td>
                                            <td className="py-3 px-3 text-right">—</td>
                                            <td className="py-3 px-3 text-right font-semibold text-zinc-800">{formatMoney(line.amount)}</td>
                                        </tr>
                                    ))}
                                    {(selectedInvoice.serviceUsages?.length ?? 0) === 0 && bill.extraLines.length === 0 && (
                                        <tr>
                                            <td colSpan={4} className="py-4 px-3 text-center text-gray-400 italic">Không sử dụng dịch vụ bổ sung nào.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>

                            {/* Payment History Table */}
                            <h3 className="text-sm font-bold uppercase text-zinc-800 mb-3 border-b pb-2">3. Lịch sử Thanh toán</h3>
                            <table className="w-full mb-8 text-sm">
                                <thead className="bg-zinc-100 text-gray-400">
                                    <tr>
                                        <th className="py-2 px-3 text-left rounded-tl-lg">Thời gian</th>
                                        <th className="py-2 px-3 text-left">Phương thức</th>
                                        <th className="py-2 px-3 text-right rounded-tr-lg">Số tiền (VND)</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(selectedInvoice?.payments?.length ?? 0) > 0 ? selectedInvoice.payments?.map((payment: any) => (
                                        <tr key={payment.id} className="border-b border-zinc-100">
                                            <td className="py-3 px-3 text-gray-500">{format(new Date(payment.createdAt), 'dd/MM/yyyy HH:mm')}</td>
                                            <td className="py-3 px-3 text-gray-500 uppercase font-medium">{payment.method}</td>
                                            <td className="py-3 px-3 text-right font-semibold text-emerald-600">{formatMoney(payment.amount)}</td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan={3} className="py-4 px-3 text-center text-gray-400 italic text-sm">Chưa có giao dịch thanh toán nào được ghi nhận.</td>
                                        </tr>
                                    )}
                                    {/* Display manual advance payment if passed as paidAmount without tracking in Payments table */}
                                    {toNumber(selectedInvoice.paidAmount) > 0 && (!selectedInvoice.payments || selectedInvoice.payments.length === 0) && (
                                        <tr className="border-b border-zinc-100">
                                            <td className="py-3 px-3 text-gray-500">{format(new Date(selectedInvoice.createdAt), 'dd/MM/yyyy HH:mm')}</td>
                                            <td className="py-3 px-3 text-gray-500 font-medium">Khách trả trước / Cọc</td>
                                            <td className="py-3 px-3 text-right font-semibold text-emerald-600">{formatMoney(selectedInvoice.paidAmount)}</td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>

                            {/* Summary Totals */}
                            <div className="flex justify-end mt-8">
                                <div className="w-full md:w-1/2 lg:w-1/3 space-y-3 border-t-2 border-zinc-200 pt-4">
                                    <div className="flex justify-between text-gray-400">
                                        <span>Tổng cấu thành:</span>
                                        <strong>{formatMoney(selectedInvoice.totalAmount)} VND</strong>
                                    </div>
                                    <div className="flex justify-between text-emerald-600">
                                        <span>Đã thanh toán:</span>
                                        <strong>{formatMoney(selectedInvoice.paidAmount)} VND</strong>
                                    </div>
                                    <div className="flex justify-between text-xl font-bold text-orange-600 border-t border-zinc-200 pt-3">
                                        <span>CẦN THANH TOÁN:</span>
                                        <span>{formatMoney(selectedInvoice.remainingAmount ?? Math.max(0, toNumber(selectedInvoice.totalAmount) - toNumber(selectedInvoice.paidAmount)))} VND</span>
                                    </div>
                                </div>
                            </div>

                            <div className="mt-16 pt-8 border-t border-zinc-200 text-center text-sm text-gray-400">
                                Cảm ơn quý khách đã sử dụng dịch vụ của chúng tôi!<br />
                                Xin chào và hẹn gặp lại.
                            </div>
                            <style dangerouslySetInnerHTML={{
                                __html: `
                                @media print {
                                    body * { visibility: hidden; }
                                    .id-print-container, .id-print-container * { visibility: visible; }
                                    .id-print-container { position: absolute; left: 0; top: 0; width: 100%; margin: 0; padding: 20px; box-shadow: none; }
                                }
                            `}} />
                        </div>
                    </>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center text-gray-400">
                        <FileText className="w-16 h-16 mb-4 opacity-20" />
                        <p>Chọn một hóa đơn bên trái để xem chi tiết</p>
                    </div>
                )}
            </div>
        </div>
    );
}
