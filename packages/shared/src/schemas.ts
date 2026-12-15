import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6),
});

export const createRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only'),
  subdomain: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  phone: z.string().trim().min(6).max(20),
  email: z.string().trim().email(),
  address: z.string().trim().min(3).max(250),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pincode: z.string().trim().min(4).max(12).optional().default('400001'),
  gstin: z.string().trim().max(20).optional().nullable(),
  brandingMode: z.enum(['PEHCHAAN_BRANDED', 'WHITE_LABEL']).optional().default('PEHCHAAN_BRANDED'),
  planCode: z.enum(['TRIAL', 'STARTER', 'GROWTH', 'ENTERPRISE']).optional().default('GROWTH'),
  initialTableCount: z.number().int().min(0).max(50).optional().default(6),
  adminName: z.string().trim().min(2).max(100).optional(),
  adminEmail: z.string().trim().email().optional(),
  adminPassword: z.string().min(8).optional(),
});

export const updateRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'ONBOARDING']).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  email: z.string().trim().email().optional(),
  address: z.string().trim().min(3).max(250).optional(),
  city: z.string().trim().min(2).max(80).optional(),
  state: z.string().trim().min(2).max(80).optional(),
  pincode: z.string().trim().min(4).max(12).optional(),
  gstin: z.string().trim().max(20).nullable().optional(),
  openingHours: z.record(z.string(), z.string()).optional(),
  logoUrl: z.string().max(500).nullable().optional(),
  coverImageUrl: z.string().max(500).nullable().optional(),
  faviconUrl: z.string().max(500).nullable().optional(),
  brandingMode: z.enum(['PEHCHAAN_BRANDED', 'WHITE_LABEL']).optional(),
  brandPrimaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  brandSecondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  brandFont: z.enum(['Plus Jakarta Sans', 'Inter', 'Outfit', 'Playfair Display']).optional(),
  customerMenuTheme: z
    .enum(['warm-bistro', 'modern-minimal', 'royal-spice', 'midnight-lounge'])
    .optional(),
  subdomain: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/).nullable().optional(),
  customDomain: z.string().trim().max(150).nullable().optional(),
});

export const updateRestaurantSettingsSchema = z.object({
  taxEnabled: z.boolean().optional(),
  taxLabel: z.string().trim().min(1).max(40).optional(),
  taxRatePercent: z.number().min(0).max(50).optional(),
  serviceChargeEnabled: z.boolean().optional(),
  serviceChargePercent: z.number().min(0).max(30).optional(),
  occupancyWarningMinutes: z.number().int().min(5).max(360).optional(),
  occupancyOverdueMinutes: z.number().int().min(10).max(480).optional(),
  alertThresholdsMinutes: z.array(z.number().int().min(5).max(480)).min(1).max(6).optional(),
  allowUpiManual: z.boolean().optional(),
  allowOtherOfflinePayments: z.boolean().optional(),
  autoDeductInventoryOnAccept: z.boolean().optional(),
  kdsSoundEnabled: z.boolean().optional(),
  takeawayEnabled: z.boolean().optional(),
});

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional().nullable(),
  sortOrder: z.number().int().min(0).max(9999).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const menuItemSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(600).optional().default(''),
  imageUrl: z.string().max(500).optional().nullable(),
  basePrice: z.number().min(0).max(100000),
  foodType: z.enum(['VEG', 'VEGAN', 'NON_VEG', 'EGG']).default('VEG'),
  prepTimeMinutes: z.number().int().min(1).max(180).optional().default(15),
  isAvailable: z.boolean().optional().default(true),
  isFeatured: z.boolean().optional().default(false),
  sortOrder: z.number().int().min(0).max(9999).optional().default(0),
  variants: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(60),
        priceDelta: z.number().min(-5000).max(50000),
        isDefault: z.boolean().optional().default(false),
        isAvailable: z.boolean().optional().default(true),
      })
    )
    .optional()
    .default([]),
  addons: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(60),
        price: z.number().min(0).max(10000),
        isAvailable: z.boolean().optional().default(true),
      })
    )
    .optional()
    .default([]),
});

export const tableSchema = z.object({
  tableNumber: z.string().trim().min(1).max(20),
  floorSection: z.string().trim().min(1).max(60).default('Main Dining'),
  capacity: z.number().int().min(1).max(40).default(4),
  posX: z.number().int().min(0).max(2000).optional().default(0),
  posY: z.number().int().min(0).max(2000).optional().default(0),
});

export const createOrderSchema = z.object({
  orderType: z.enum(['DINE_IN', 'TAKEAWAY']),
  tableId: z.string().uuid().optional().nullable(),
  qrToken: z.string().trim().min(6).max(120).optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(120),
  customerName: z.string().trim().max(100).optional().nullable(),
  customerPhone: z.string().trim().max(20).optional().nullable(),
  specialInstructions: z.string().trim().max(500).optional().nullable(),
  discountCode: z.string().trim().max(40).optional().nullable(),
  discountAmount: z.number().min(0).max(100000).optional(),
  discountReason: z.string().trim().max(120).optional().nullable(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        variantId: z.string().uuid().optional().nullable(),
        addonIds: z.array(z.string().uuid()).optional().default([]),
        quantity: z.number().int().min(1).max(50),
        specialInstructions: z.string().trim().max(300).optional().nullable(),
      })
    )
    .min(1),
});

export const serviceRequestSchema = z.object({
  tableId: z.string().uuid(),
  qrToken: z.string().trim().min(6).max(120).optional(),
  requestType: z.enum(['WAITER', 'WATER', 'BILL', 'OTHER']),
  message: z.string().trim().max(300).optional().nullable(),
});

export const recordPaymentSchema = z.object({
  orderId: z.string().uuid(),
  paymentMethod: z.enum(['CASH', 'UPI_MANUAL', 'CARD_OFFLINE', 'OTHER_OFFLINE']),
  amount: z.number().positive().max(1000000),
  markVerified: z.boolean().optional().default(false),
  referenceCode: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const reservationSchema = z.object({
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim().min(6).max(20),
  partySize: z.number().int().min(1).max(40),
  reservationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reservationTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMinutes: z.number().int().min(30).max(360).optional().default(90),
  tableId: z.string().uuid().optional().nullable(),
  specialRequests: z.string().trim().max(400).optional().nullable(),
});

export const inventoryItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sku: z.string().trim().max(60).optional().nullable(),
  unit: z.string().trim().min(1).max(30),
  currentStock: z.number().min(0).max(1000000).default(0),
  reorderLevel: z.number().min(0).max(1000000).default(5),
  costPerUnit: z.number().min(0).max(1000000).default(0),
  supplierId: z.string().uuid().optional().nullable(),
});

export const stockMovementSchema = z.object({
  inventoryItemId: z.string().uuid(),
  movementType: z.enum(['PURCHASE', 'CONSUMPTION', 'ADJUSTMENT', 'WASTAGE', 'RETURN']),
  quantityDelta: z.number().refine((v) => v !== 0, 'Quantity delta cannot be zero'),
  unitCost: z.number().min(0).max(1000000).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
});
