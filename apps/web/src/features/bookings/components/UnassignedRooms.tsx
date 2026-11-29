'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRooms } from '@/features/rooms/hooks/use-rooms';
import type { Room } from '@/features/rooms/services/room.service';
import { formatMoney } from '@/lib/format';
import type { UnassignedRoom } from '../services/booking.service';

const OUT_OF_SERVICE: Room['status'][] = ['MAINTENANCE', 'BLOCKED'];

interface Props {
    propertyId: string;
    unassignedRooms: UnassignedRoom[];
    /** Room ids the booking already holds */
    assignedRoomIds: string[];
    nights: number;
    disabled?: boolean;
    /** Adds the room to the booking (PATCH roomId + addRoom); the server checks availability */
    onAssign: (roomId: string) => Promise<unknown>;
}

/**
 * Rooms sold (e.g. by an OTA) that have no physical room yet. Their price already counts in the
 * bill; picking a room places one of them at the sold price.
 */
export function UnassignedRooms({ propertyId, unassignedRooms, assignedRoomIds, nights, disabled, onAssign }: Props) {
    const { data: rooms = [] } = useRooms(propertyId);
    const [picked, setPicked] = useState<Record<number, string>>({});
    const [busyIndex, setBusyIndex] = useState<number | null>(null);

    if (!unassignedRooms.length) return null;

    const candidates = (roomTypeId?: string) =>
        (rooms as Room[])
            .filter((room) => !OUT_OF_SERVICE.includes(room.status) && !assignedRoomIds.includes(room.id))
            .filter((room) => !roomTypeId || room.roomTypeId === roomTypeId)
            .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));

    const assign = async (index: number) => {
        const roomId = picked[index];
        if (!roomId) return;
        setBusyIndex(index);
        try {
            await onAssign(roomId);
            setPicked({});
        } catch {
            // the mutation shows the server's error message
        } finally {
            setBusyIndex(null);
        }
    };

    return (
        <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-700">
                <AlertTriangle className="h-4 w-4" />
                {unassignedRooms.length} phòng đã bán nhưng chưa xếp phòng
            </p>
            {unassignedRooms.map((entry, index) => {
                const options = candidates(entry.roomTypeId);
                return (
                    <div key={index} className="mb-2 flex flex-wrap items-center gap-2 last:mb-0">
                        <div className="min-w-[140px] flex-1">
                            <p className="text-sm font-medium text-gray-700">{entry.label}</p>
                            <p className="text-xs text-gray-500">
                                {formatMoney(entry.nightly)}đ / đêm · {nights} đêm
                            </p>
                        </div>
                        <Select
                            value={picked[index] ?? ''}
                            onValueChange={(value) => setPicked({ [index]: value })}
                            disabled={disabled || options.length === 0}
                        >
                            <SelectTrigger className="h-8 w-[150px] bg-white text-sm">
                                <SelectValue placeholder={options.length ? 'Chọn phòng' : 'Không có phòng'} />
                            </SelectTrigger>
                            <SelectContent>
                                {options.map((room) => (
                                    <SelectItem key={room.id} value={room.id}>
                                        P. {room.roomNumber}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Button
                            size="sm"
                            className="h-8 bg-amber-600 text-white hover:bg-amber-700"
                            disabled={disabled || !picked[index] || busyIndex !== null}
                            onClick={() => assign(index)}
                        >
                            {busyIndex === index ? 'Đang xếp…' : 'Xếp phòng'}
                        </Button>
                    </div>
                );
            })}
        </div>
    );
}
