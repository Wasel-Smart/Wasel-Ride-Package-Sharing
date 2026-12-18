import type { Driver } from '../services/ride';

export type RootStackParamList = {
  Onboarding: undefined;
  VehicleForm: { vehicleId?: string };

  SignIn: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  PhoneAuth: undefined;
  ProfileEdit: undefined;
  Profile: undefined;
  SecuritySettings: undefined;
  RateRide: { rideId: string; driverName: string; driverId?: string; tripId?: string };
  ReportIssue: { rideId?: string; driverName?: string };
  Chat: { rideId: string; driverName: string; driverId?: string; tripId?: string };
  LiveTracking: { rideId: string };
  AdvancedSearch: undefined;
  ScheduledRide: undefined;
  Safety: undefined;
  Trips: undefined;
  Bus: undefined;
  BusTab: undefined;
  Driver: undefined;
  Notifications: undefined;
  Tabs: undefined;
  More: undefined;
  Map: undefined;
  Networks: undefined;
  Wallet: undefined;
  Packages: undefined;
  DriverProfile: { driverId: string; driver?: Driver };
  PaymentMethods: undefined;
  Receipt: { paymentId: string; receiptData?: { rideId: string; date: string; origin: string; destination: string; total: string; paymentMethod: string } };
  Settings: undefined;
  TrustCenter: undefined;
};

export type RootStackRoute = keyof RootStackParamList;
