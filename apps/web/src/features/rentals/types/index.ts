export interface Vehicle {
  id: string;
  name: string;
  plateNumber: string;
  provider?: string;
  type: 'SCOOTER' | 'MANUAL' | 'OTHER' | string;
  dailyPrice: number;
  status: 'AVAILABLE' | 'RENTED' | 'MAINTENANCE';
  propertyId: string;
}

export interface Rental {
  id: string;
  vehicleId?: string;
  vehicleName?: string;
  plateNumber?: string;
  type?: string;
  provider?: string;
  guestName?: string;
  guestPhone?: string;
  startTime: string;
  endTime: string;
  actualPickupTime?: string;
  actualReturnTime?: string;
  pricePerDay: number;
  totalAmount: number;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  bookingId?: string;
  notes?: string;
  vehicle?: Vehicle;
  booking?: any;
}

export interface CreateVehicleDto {
  name: string;
  plateNumber: string;
  provider?: string;
  type: string;
  dailyPrice: number;
  propertyId: string;
}

export interface UpdateVehicleDto {
  name?: string;
  plateNumber?: string;
  provider?: string;
  type?: string;
  dailyPrice?: number;
  status?: 'AVAILABLE' | 'RENTED' | 'MAINTENANCE';
}

export interface CreateRentalDto {
  vehicleId?: string;
  vehicleName?: string;
  plateNumber?: string;
  type?: string;
  provider?: string;
  bookingId?: string;
  guestName?: string;
  guestPhone?: string;
  startTime: string;
  endTime: string;
  pricePerDay: number;
  notes?: string;
  propertyId: string;
}

export interface UpdateRentalDto {
  vehicleId?: string | null;
  vehicleName?: string;
  plateNumber?: string;
  type?: string;
  provider?: string;
  bookingId?: string | null;
  guestName?: string;
  guestPhone?: string;
  startTime?: string;
  endTime?: string;
  pricePerDay?: number;
  notes?: string;
}
