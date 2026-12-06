/**
 * Mobile Bus Service
 * Handles bus route fetching and server-backed bus ticket booking.
 */

import { apiClient } from '../lib/api';

export interface BusRoute {
  routeId: string;
  origin: string;
  destination: string;
  departureTime: string;
  arrivalTime: string;
  price: number;
  availableSeats: number;
  operator: string;
}

export interface BusSearchParams {
  origin?: string;
  destination?: string;
  date?: string;
}

export interface BusBookParams {
  routeId: string;
  travelDate?: string;
  seats?: number;
  departureTime?: string;
  seatPreference?: 'window' | 'aisle' | 'front-zone';
  scheduleMode?: 'depart-now' | 'schedule-later';
}

class BusService {
  async searchRoutes(params: BusSearchParams = {}): Promise<BusRoute[]> {
    const queryParams = new URLSearchParams({
      ...(params.origin && { from: params.origin }),
      ...(params.destination && { to: params.destination }),
      ...(params.date && { date: params.date }),
    });
    const qs = queryParams.toString();
    const res = await apiClient.get<{ routes?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>(
      `bus/routes${qs ? `?${qs}` : ''}`,
    );
    if (res.error) {
      throw new Error(res.error);
    }

    const list = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.data?.routes)
        ? res.data.routes
        : [];

    return list.map((row, idx) => ({
      routeId: String(row.id ?? row.route_id ?? row.routeId ?? `bus-${idx}`),
      origin: String(row.from ?? row.from_city ?? row.origin ?? ''),
      destination: String(row.to ?? row.to_city ?? row.destination ?? ''),
      departureTime: String(row.dep ?? row.departs ?? row.departureTime ?? '08:00'),
      arrivalTime: String(row.arr ?? row.arrives ?? row.arrivalTime ?? ''),
      price: Number(row.price ?? row.priceJod ?? 0),
      availableSeats: Number(row.seats ?? row.availableSeats ?? 0),
      operator: String(row.company ?? row.operator ?? 'JETT'),
    }));
  }

  async bookRoute(input: string | BusBookParams): Promise<{ bookingId: string; ticketCode?: string }> {
    const payload: BusBookParams =
      typeof input === 'string'
        ? { routeId: input, travelDate: new Date().toISOString().slice(0, 10), seats: 1 }
        : {
            routeId: input.routeId,
            travelDate: input.travelDate ?? new Date().toISOString().slice(0, 10),
            seats: input.seats ?? 1,
            departureTime: input.departureTime,
            seatPreference: input.seatPreference ?? 'window',
            scheduleMode: input.scheduleMode ?? 'schedule-later',
          };

    const res = await apiClient.post<{ bookingId?: string; id?: string; ticketCode?: string }>(
      'bus/bookings',
      payload,
    );
    if (res.error || !res.data) {
      throw new Error(res.error ?? 'Bus booking failed');
    }

    return {
      bookingId: String(res.data.bookingId ?? res.data.id ?? ''),
      ticketCode: res.data.ticketCode ? String(res.data.ticketCode) : undefined,
    };
  }
}

export const busService = new BusService();
