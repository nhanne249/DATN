'use client';

import React from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ArrowLeft, RefreshCw, Hotel, Layers } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { roomService } from '@/features/rooms/services/room.service';
import { RoomAssetTable } from '@/features/asset/components/RoomAssetTable';
import { useAuthStore } from '@/store/use-auth-store';

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  AVAILABLE: { label: 'Trống', color: 'bg-green-100 text-green-700 border-green-200' },
  OCCUPIED: { label: 'Đang ở', color: 'bg-blue-100 text-blue-700 border-blue-200' },
  CLEANING: { label: 'Đang dọn', color: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
  MAINTENANCE: { label: 'Bảo trì', color: 'bg-orange-100 text-orange-700 border-orange-200' },
  BLOCKED: { label: 'Khóa', color: 'bg-red-100 text-red-700 border-red-200' },
};

export default function RoomDetailPage() {
  const params = useParams();
  const router = useRouter();
  const roomId = params.id as string;
  const { activePropertyId, user } = useAuthStore();
  const propertyId = activePropertyId || '';

  const { data: room, isLoading, refetch } = useQuery({
    queryKey: ['room', roomId, user?.id, propertyId],
    queryFn: () => roomService.getRoom(roomId).then((r) => r.data),
    enabled: !!roomId,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-gray-400">
        <RefreshCw className="animate-spin mr-2" size={18} />
        Đang tải...
      </div>
    );
  }

  if (!room) {
    return (
      <div className="p-6 space-y-4">
        <Button variant="ghost" onClick={() => router.back()}>
          <ArrowLeft size={16} className="mr-2" /> Quay lại
        </Button>
        <Card>
          <CardContent className="py-16 text-center text-gray-400">
            Không tìm thấy phòng
          </CardContent>
        </Card>
      </div>
    );
  }

  const statusCfg = STATUS_CONFIG[room.status] || STATUS_CONFIG.AVAILABLE;

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => router.back()}>
            <ArrowLeft size={18} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Hotel className="text-violet-600" size={24} />
              Phòng {room.roomNumber}
            </h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {room.roomType?.name || '—'}
              {room.floor && ` · Tầng ${room.floor}`}
              {room.area && ` · Khu ${room.area}`}
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => refetch()}>
          <RefreshCw size={16} className="mr-2" /> Làm mới
        </Button>
      </div>

      {/* Room info */}
      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-6 text-sm">
            <div>
              <span className="text-gray-500">Trạng thái: </span>
              <Badge variant="outline" className={statusCfg.color}>
                {statusCfg.label}
              </Badge>
            </div>
            {room.floor && (
              <div>
                <span className="text-gray-500">Tầng: </span>
                <span className="font-medium">{room.floor}</span>
              </div>
            )}
            {room.area && (
              <div>
                <span className="text-gray-500">Khu: </span>
                <span className="font-medium">{room.area}</span>
              </div>
            )}
            <div>
              <span className="text-gray-500">Loại: </span>
              <span className="font-medium">{room.roomType?.name || '—'}</span>
            </div>
          </div>
          {room.notes && (
            <p className="text-sm text-gray-500 mt-2">{room.notes}</p>
          )}
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="assets">
        <TabsList className="bg-gray-50 border border-gray-200 p-1 rounded-lg">
          <TabsTrigger
            value="assets"
            className="data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm text-gray-500"
          >
            <Layers size={14} className="mr-1.5" />
            Vật tư ({room.roomAssets?.length || 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="assets" className="mt-4">
          <RoomAssetTable roomId={roomId} propertyId={propertyId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
