export type PlatformRoleCode =
  | 'super_admin'
  | 'restaurant_admin'
  | 'manager'
  | 'kitchen'
  | 'waiter'
  | 'cashier';

export type RestaurantStatus = 'ACTIVE' | 'SUSPENDED' | 'ONBOARDING';

export type BrandingMode = 'PEHCHAAN_BRANDED' | 'WHITE_LABEL';

export type CustomerMenuTheme = 'warm-bistro' | 'modern-minimal' | 'royal-spice' | 'midnight-lounge';

export type BrandFont = 'Plus Jakarta Sans' | 'Inter' | 'Outfit' | 'Playfair Display';

export type SubscriptionPlanCode = 'TRIAL' | 'STARTER' | 'GROWTH' | 'ENTERPRISE';

export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'SUSPENDED' | 'CANCELLED';

export type FoodType = 'VEG' | 'VEGAN' | 'NON_VEG' | 'EGG';

export type TableStatus = 'AVAILABLE' | 'RESERVED' | 'OCCUPIED' | 'CLEANING';

export type OccupancySessionStatus = 'ACTIVE' | 'ENDED';

export type OccupancyAlertLevel = 'NORMAL' | 'WARNING' | 'OVERDUE';

export type OrderType = 'DINE_IN' | 'TAKEAWAY';

export type OrderStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export type PaymentMethod = 'CASH' | 'UPI_MANUAL' | 'CARD_OFFLINE' | 'OTHER_OFFLINE';

export type PaymentStatus = 'PENDING' | 'RECORDED' | 'VERIFIED' | 'REFUNDED' | 'VOID';

export type ServiceRequestType = 'WAITER' | 'WATER' | 'BILL' | 'CLEANING' | 'OTHER';

export type ServiceRequestStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type ReservationStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'SEATED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export type StockMovementType = 'PURCHASE' | 'CONSUMPTION' | 'ADJUSTMENT' | 'WASTAGE' | 'RETURN';

export const ROLE_PERMISSIONS: Record<PlatformRoleCode, string[]> = {
  super_admin: ['*'],
  restaurant_admin: [
    'restaurant:read',
    'restaurant:write',
    'menu:read',
    'menu:write',
    'table:read',
    'table:write',
    'order:read',
    'order:write',
    'kitchen:read',
    'kitchen:write',
    'waiter:read',
    'waiter:write',
    'pos:read',
    'pos:write',
    'payment:record',
    'payment:verify',
    'inventory:read',
    'inventory:write',
    'reservation:read',
    'reservation:write',
    'customer:read',
    'customer:write',
    'staff:read',
    'staff:write',
    'analytics:read',
    'branding:write',
  ],
  manager: [
    'restaurant:read',
    'menu:read',
    'menu:write',
    'table:read',
    'table:write',
    'order:read',
    'order:write',
    'kitchen:read',
    'kitchen:write',
    'waiter:read',
    'waiter:write',
    'pos:read',
    'pos:write',
    'payment:record',
    'payment:verify',
    'inventory:read',
    'inventory:write',
    'reservation:read',
    'reservation:write',
    'customer:read',
    'customer:write',
    'staff:read',
    'analytics:read',
  ],
  kitchen: ['restaurant:read', 'menu:read', 'order:read', 'kitchen:read', 'kitchen:write'],
  waiter: [
    'restaurant:read',
    'menu:read',
    'table:read',
    'table:write',
    'order:read',
    'order:write',
    'waiter:read',
    'waiter:write',
    'reservation:read',
  ],
  cashier: [
    'restaurant:read',
    'menu:read',
    'table:read',
    'order:read',
    'order:write',
    'pos:read',
    'pos:write',
    'payment:record',
    'payment:verify',
    'customer:read',
  ],
};

export const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ['ACCEPTED', 'REJECTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'READY', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'COMPLETED', 'CANCELLED'],
  SERVED: ['COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
};

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  isSuperAdmin: boolean;
  memberships: Array<{
    restaurantId: string;
    restaurantName: string;
    restaurantSlug: string;
    roleCode: PlatformRoleCode;
    isDemo: boolean;
  }>;
}

export interface OrderCalculationLine {
  unitPrice: number;
  quantity: number;
  addonsTotalPerUnit: number;
}

export interface OrderTotalsBreakdown {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  serviceChargeAmount: number;
  grandTotal: number;
}
