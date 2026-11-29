'use client';

import React, { useMemo, useState } from 'react';
import {
    Plus, Search, Filter, Download, Wallet,
    TrendingUp, TrendingDown, DollarSign, X
} from 'lucide-react';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { useExpenses, usePayments, useFinanceMutation } from '@/features/finance/hooks/use-finance';
import { ExpenseTable } from '@/features/finance/components/ExpenseTable';
import { PaymentTable } from '@/features/finance/components/PaymentTable';
import { ExpenseModal } from '@/features/finance/components/ExpenseModal';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuthStore } from '@/store/use-auth-store';
import { CreateExpenseDto, Expense, PaymentMethod } from '@/features/finance/types';
import { downloadCsvReport } from '@/features/bookings/services/report.service';
import { sumBy, toNumber } from '@/lib/format';

const PAYMENT_METHOD_LABELS: Record<string, string> = {
    [PaymentMethod.CASH]: 'Tiền mặt',
    [PaymentMethod.TRANSFER]: 'Chuyển khoản',
    [PaymentMethod.CREDIT_CARD]: 'Thẻ tín dụng',
    [PaymentMethod.MOMO]: 'MoMo',
    [PaymentMethod.VN_PAY]: 'VNPAY',
    [PaymentMethod.OTHER]: 'Khác',
};

const toDateKey = (value?: string | Date | null) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return format(d, 'yyyy-MM-dd');
};

export default function FinancePage() {
    const { activePropertyId: propertyId } = useAuthStore();
    const [activeTab, setActiveTab] = useState('payments');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedExpense, setSelectedExpense] = useState<Expense | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [methodFilter, setMethodFilter] = useState('ALL');
    const [categoryFilter, setCategoryFilter] = useState('ALL');

    const { data: expenses = [], isLoading: loadingExpenses } = useExpenses(propertyId || '');
    const { data: payments = [], isLoading: loadingPayments } = usePayments(propertyId || '');
    const { createExpense, updateExpense, removeExpense } = useFinanceMutation();

    const expenseCategories = useMemo(() => {
        const set = new Set<string>();
        expenses.forEach((e) => {
            if (e.category) set.add(e.category);
        });
        return Array.from(set).sort();
    }, [expenses]);

    const filteredPayments = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        return payments.filter((p) => {
            if (methodFilter !== 'ALL' && p.method !== methodFilter) {
                return false;
            }
            const dateKey = toDateKey(p.createdAt);
            if (startDate && (!dateKey || dateKey < startDate)) return false;
            if (endDate && (!dateKey || dateKey > endDate)) return false;
            if (!term) return true;
            const methodLabel = (PAYMENT_METHOD_LABELS[p.method] || p.method || '').toLowerCase();
            return (
                p.id?.toLowerCase().includes(term) ||
                p.booking?.code?.toLowerCase().includes(term) ||
                p.booking?.guest?.name?.toLowerCase().includes(term) ||
                p.notes?.toLowerCase().includes(term) ||
                p.reference?.toLowerCase().includes(term) ||
                methodLabel.includes(term)
            );
        });
    }, [payments, searchTerm, startDate, endDate, methodFilter]);

    const filteredExpenses = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        return expenses.filter((e) => {
            if (categoryFilter !== 'ALL' && e.category !== categoryFilter) {
                return false;
            }
            const dateKey = toDateKey(e.date);
            if (startDate && (!dateKey || dateKey < startDate)) return false;
            if (endDate && (!dateKey || dateKey > endDate)) return false;
            if (!term) return true;
            return (
                e.id?.toLowerCase().includes(term) ||
                e.code?.toLowerCase().includes(term) ||
                e.title?.toLowerCase().includes(term) ||
                e.category?.toLowerCase().includes(term) ||
                e.description?.toLowerCase().includes(term)
            );
        });
    }, [expenses, searchTerm, startDate, endDate, categoryFilter]);

    const activeFilterCount = [
        Boolean(startDate),
        Boolean(endDate),
        methodFilter !== 'ALL',
        categoryFilter !== 'ALL',
    ].filter(Boolean).length;

    const resetFilters = () => {
        setStartDate('');
        setEndDate('');
        setMethodFilter('ALL');
        setCategoryFilter('ALL');
    };

    const totalIncome = sumBy(filteredPayments, (p) => p.amount);
    const totalExpense = sumBy(filteredExpenses, (e) => e.amount);
    const balance = totalIncome - totalExpense;

    const handleExportReport = () => {
        downloadCsvReport(`bao-cao-tai-chinh-${format(new Date(), 'yyyy-MM-dd')}.csv`, [
            {
                title: 'Tổng quan Tài chính',
                headers: ['Chỉ tiêu', 'Số tiền (VND)'],
                rows: [
                    ['Tổng doanh thu (Phiếu thu)', totalIncome],
                    ['Tổng chi phí (Phiếu chi)', totalExpense],
                    ['Lợi nhuận gộp', balance],
                ],
            },
            {
                title: `Danh sách Phiếu thu (${filteredPayments.length})`,
                headers: ['Mã giao dịch', 'Mã đặt phòng', 'Khách hàng', 'Số tiền (VND)', 'Phương thức', 'Thời gian', 'Ghi chú'],
                rows: filteredPayments.map((p) => [
                    p.id.substring(0, 8).toUpperCase(),
                    p.booking?.code || 'N/A',
                    p.booking?.guest?.name || 'Khách vãng lai',
                    toNumber(p.amount),
                    PAYMENT_METHOD_LABELS[p.method] || p.method,
                    p.createdAt ? format(new Date(p.createdAt), 'dd/MM/yyyy HH:mm') : '',
                    p.notes || '',
                ]),
            },
            {
                title: `Danh sách Phiếu chi (${filteredExpenses.length})`,
                headers: ['Mã chi', 'Hạng mục', 'Nội dung', 'Số tiền (VND)', 'Ngày chi', 'Định kỳ', 'Ghi chú'],
                rows: filteredExpenses.map((e) => [
                    e.code || e.id.substring(0, 8).toUpperCase(),
                    e.category,
                    e.title || '',
                    toNumber(e.amount),
                    e.date ? format(new Date(e.date), 'dd/MM/yyyy') : '',
                    e.isRecurring ? 'Có' : 'Không',
                    e.description || '',
                ]),
            },
        ]);
        toast.success('Đã xuất báo cáo tài chính (.csv)');
    };

    const handleCreateExpense = (data: CreateExpenseDto) => {
        if (selectedExpense) {
            updateExpense.mutate({ id: selectedExpense.id, dto: data });
        } else {
            createExpense.mutate(data);
        }
        setIsModalOpen(false);
        setSelectedExpense(null);
    };

    const handleEditExpense = (expense: Expense) => {
        setSelectedExpense(expense);
        setIsModalOpen(true);
    };

    const handleDeleteExpense = (id: string) => {
        if (confirm('Bạn có chắc chắn muốn xóa phiếu chi này?')) {
            removeExpense.mutate({ id, propertyId: propertyId || '' });
        }
    };

    return (
        <div className="flex-1 space-y-6 p-8 pt-6 bg-gray-50 min-h-screen text-gray-900">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-gray-200 pb-5">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight flex items-center gap-2">
                        <Wallet className="h-6 w-6 text-blue-500" />
                        Quản lý Tài chính
                    </h2>
                    <p className="text-gray-400 mt-1">
                        Theo dõi doanh thu, chi phí và lợi nhuận của khách sạn.
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <Button
                        variant="outline"
                        className="bg-gray-50 border-gray-200 text-gray-600 hover:bg-gray-100"
                        onClick={handleExportReport}
                    >
                        <Download className="mr-2 h-4 w-4" /> Xuất báo cáo
                    </Button>
                    <Button
                        className="bg-blue-600 hover:bg-blue-700 text-white"
                        onClick={() => {
                            setSelectedExpense(null);
                            setIsModalOpen(true);
                        }}
                    >
                        <Plus className="mr-2 h-4 w-4" /> Tạo phiếu chi
                    </Button>
                </div>
            </div>

            {/* Stats Overview */}
            <div className="grid gap-6 md:grid-cols-3">
                <Card className="bg-gray-50 border-gray-200 border-b-2 border-b-emerald-500/50">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-gray-500">Tổng doanh thu (Phiếu thu)</CardTitle>
                        <TrendingUp className="h-4 w-4 text-emerald-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-emerald-400">+{totalIncome.toLocaleString('vi-VN')}₫</div>
                        <p className="text-xs text-gray-400 mt-1">Dựa trên các khoản thanh toán</p>
                    </CardContent>
                </Card>
                <Card className="bg-gray-50 border-gray-200 border-b-2 border-b-rose-500/50">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-gray-500">Tổng chi phí (Phiếu chi)</CardTitle>
                        <TrendingDown className="h-4 w-4 text-rose-500" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold text-rose-400">-{totalExpense.toLocaleString('vi-VN')}₫</div>
                        <p className="text-xs text-gray-400 mt-1">Lương, điện nước, vận hành...</p>
                    </CardContent>
                </Card>
                <Card className="bg-gray-50 border-gray-200 border-b-2 border-b-blue-500/50">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium text-gray-500">Lợi nhuận gộp</CardTitle>
                        <DollarSign className="h-4 w-4 text-blue-500" />
                    </CardHeader>
                    <CardContent>
                        <div className={`text-2xl font-bold ${balance >= 0 ? 'text-blue-400' : 'text-rose-400'}`}>
                            {balance.toLocaleString('vi-VN')}₫
                        </div>
                        <p className="text-xs text-gray-400 mt-1">Kết quả kinh doanh (Dự kiến)</p>
                    </CardContent>
                </Card>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-4 py-2">
                <div className="flex flex-1 items-center gap-3">
                    <div className="relative w-full max-w-sm">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                        <Input
                            placeholder="Tìm kiếm giao dịch..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="bg-white border-gray-200 pl-9 focus-visible:ring-blue-500"
                        />
                    </div>
                    <Popover>
                        <PopoverTrigger asChild>
                            <Button
                                variant="outline"
                                className={
                                    activeFilterCount > 0
                                        ? 'bg-blue-50 border-blue-300 text-blue-700 hover:bg-blue-100'
                                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-100'
                                }
                            >
                                <Filter className="mr-2 h-4 w-4" />
                                Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent className="w-80 bg-white border-gray-200 text-gray-900 space-y-4" align="start">
                            <div className="flex items-center justify-between">
                                <h4 className="font-semibold text-sm">Bộ lọc giao dịch</h4>
                                {activeFilterCount > 0 && (
                                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-gray-500" onClick={resetFilters}>
                                        <X className="h-3 w-3 mr-1" /> Xóa lọc
                                    </Button>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div className="space-y-1">
                                    <Label className="text-xs text-gray-500">Từ ngày</Label>
                                    <Input
                                        type="date"
                                        value={startDate}
                                        onChange={(e) => setStartDate(e.target.value)}
                                        className="bg-gray-50 border-gray-200 h-9 text-xs"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs text-gray-500">Đến ngày</Label>
                                    <Input
                                        type="date"
                                        value={endDate}
                                        onChange={(e) => setEndDate(e.target.value)}
                                        className="bg-gray-50 border-gray-200 h-9 text-xs"
                                    />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Phương thức thanh toán (Phiếu thu)</Label>
                                <Select value={methodFilter} onValueChange={setMethodFilter}>
                                    <SelectTrigger className="bg-gray-50 border-gray-200 h-9 text-xs">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="bg-white border-gray-200">
                                        <SelectItem value="ALL">Tất cả phương thức</SelectItem>
                                        <SelectItem value={PaymentMethod.CASH}>Tiền mặt</SelectItem>
                                        <SelectItem value={PaymentMethod.TRANSFER}>Chuyển khoản</SelectItem>
                                        <SelectItem value={PaymentMethod.CREDIT_CARD}>Thẻ tín dụng</SelectItem>
                                        <SelectItem value={PaymentMethod.MOMO}>MoMo</SelectItem>
                                        <SelectItem value={PaymentMethod.VN_PAY}>VNPAY</SelectItem>
                                        <SelectItem value={PaymentMethod.OTHER}>Khác</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label className="text-xs text-gray-500">Hạng mục chi phí (Phiếu chi)</Label>
                                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                                    <SelectTrigger className="bg-gray-50 border-gray-200 h-9 text-xs">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="bg-white border-gray-200">
                                        <SelectItem value="ALL">Tất cả hạng mục</SelectItem>
                                        {expenseCategories.map((cat) => (
                                            <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </PopoverContent>
                    </Popover>
                </div>
            </div>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
                <TabsList className="bg-gray-50 border border-gray-200 p-1">
                    <TabsTrigger value="payments" className="data-[state=active]:bg-gray-100 rounded-md py-2 px-6">
                        Phiếu thu (Doanh thu)
                    </TabsTrigger>
                    <TabsTrigger value="expenses" className="data-[state=active]:bg-gray-100 rounded-md py-2 px-6">
                        Phiếu chi (Chi phí)
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="payments" className="m-0">
                    {loadingPayments ? (
                        <div className="space-y-3">
                            <Skeleton className="h-12 w-full bg-gray-50" />
                            <Skeleton className="h-[400px] w-full bg-gray-50" />
                        </div>
                    ) : (
                        <PaymentTable payments={filteredPayments} />
                    )}
                </TabsContent>

                <TabsContent value="expenses" className="m-0">
                    {loadingExpenses ? (
                        <div className="space-y-3">
                            <Skeleton className="h-12 w-full bg-gray-50" />
                            <Skeleton className="h-[400px] w-full bg-gray-50" />
                        </div>
                    ) : (
                        <ExpenseTable
                            expenses={filteredExpenses}
                            onEdit={handleEditExpense}
                            onDelete={handleDeleteExpense}
                        />
                    )}
                </TabsContent>
            </Tabs>

            <ExpenseModal
                isOpen={isModalOpen}
                onClose={() => {
                    setIsModalOpen(false);
                    setSelectedExpense(null);
                }}
                onSubmit={handleCreateExpense}
                expense={selectedExpense}
                propertyId={propertyId || ''}
                isPending={createExpense.isPending || updateExpense.isPending}
            />
        </div>
    );
}
