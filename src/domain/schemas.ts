import { z } from 'zod';

const SAFE_ID = /^[a-zA-Z0-9_-]{1,128}$/;

// Rejects forbidden 12-digit Aadhaar patterns in free text where accidental input occurs
export function containsLikelyAadhaar(text: string): boolean {
  return /\b[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}\b/.test(text);
}

export function stripHtmlTags(input: string): string {
  return input.replace(/<[^>]*>?/gm, '').trim();
}

export const resourceCategoryEnum = z.enum([
  'drinking_water',
  'packaged_food',
  'hygiene',
  'clothing',
  'blankets',
  'shelter_materials',
  'sanitation',
  'medical_supplies',
  'transport_capacity',
  'logistical_equipment',
  'other_approved',
]);

export const citizenRequestInputSchema = z
  .object({
    incidentId: z.string().regex(SAFE_ID, 'Invalid incident ID'),
    zoneId: z.string().regex(SAFE_ID).optional(),
    localityText: z
      .string()
      .trim()
      .min(2, 'Enter your locality or ward landmark')
      .max(200, 'Locality must be 200 characters or fewer'),
    locationSource: z.enum(['gps', 'manual']),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    category: resourceCategoryEnum,
    resourceId: z.string().regex(SAFE_ID).optional(),
    requestedQty: z.number().positive('Quantity must be greater than 0').max(100000),
    description: z
      .string()
      .trim()
      .min(4, 'Describe the assistance needed (at least 4 characters)')
      .max(1000, 'Description must be 1000 characters or fewer')
      .refine((v) => !containsLikelyAadhaar(v), {
        message: 'Do not enter Aadhaar or government ID numbers for your privacy.',
      }),
    contactChannel: z.string().trim().max(120).optional(),
    consentGiven: z.literal(true, {
      error: 'Explicit consent is required to submit a request.',
    }),
    clientOperationId: z.string().min(4).max(128),
  })
  .strict();

export const organizationApplicationSchema = z
  .object({
    orgName: z.string().trim().min(2).max(160),
    orgType: z.enum(['ngo', 'ddma_govt', 'municipal', 'supplier']),
    registrationNumber: z.string().trim().min(3).max(80),
    operatingDistricts: z.array(z.string().trim().min(2).max(60)).min(1).max(20),
    contactEmail: z.string().trim().email().max(180),
    contactPhone: z.string().trim().min(7).max(24),
  })
  .strict();

export const pledgeInputSchema = z
  .object({
    incidentId: z.string().regex(SAFE_ID),
    resourceId: z.string().regex(SAFE_ID),
    offeredQty: z.number().positive().max(1000000),
    originalUnit: z.string().trim().min(1).max(32),
    condition: z.enum(['new', 'good', 'refurbished']),
    expiryDate: z.string().nullable(),
    availableFrom: z.string().min(4).max(40),
    availableUntil: z.string().min(4).max(40),
    logisticsMode: z.enum(['supplier_delivery', 'pickup_required']),
    pickupLocation: z.string().trim().max(200).optional(),
    restrictions: z.string().trim().max(240).optional(),
  })
  .strict();

export const inventoryIntakeSchema = z
  .object({
    warehouseId: z.string().regex(SAFE_ID),
    resourceId: z.string().regex(SAFE_ID),
    lotCode: z.string().trim().min(2).max(64),
    qty: z.number().positive().max(1000000),
    unit: z.string().trim().min(1).max(32),
    condition: z.enum(['new', 'good', 'usable_minor_wear']),
    expiryDate: z.string().nullable(),
    medicalAuthorized: z.boolean(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const requirementVerifySchema = z
  .object({
    incidentId: z.string().regex(SAFE_ID),
    zoneId: z.string().regex(SAFE_ID),
    resourceId: z.string().regex(SAFE_ID),
    periodKey: z.string().trim().min(2).max(40),
    verifiedQty: z.number().min(0).max(5000000),
    priorityLevel: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    verificationSource: z.string().trim().min(3).max(160),
  })
  .strict();

export const volunteerProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    ageBracket: z.enum(['18_plus', 'under_18']),
    skills: z.array(z.string().trim().min(2).max(48)).min(1).max(20),
    languages: z.array(z.string().trim().min(2).max(16)).min(1).max(10),
    preferredDistricts: z.array(z.string().trim().min(2).max(60)).min(1).max(15),
    affiliatedOrgId: z.string().regex(SAFE_ID).optional(),
    maxConcurrentTasks: z.number().int().min(1).max(5),
    safetyPolicyAccepted: z.literal(true),
  })
  .strict();

export const operationalSettingsSchema = z
  .object({
    publicIncidentInfo: z.boolean(),
    citizenRequests: z.boolean(),
    orgOnboarding: z.boolean(),
    volunteerRegistration: z.boolean(),
    liveCommitments: z.boolean(),
    allocationApprovals: z.boolean(),
    dispatchManagement: z.boolean(),
    distributionRecording: z.boolean(),
    optionalAiEnabled: z.boolean(),
    emergencySuspension: z.boolean(),
    suspensionBanner: z.string().max(280),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

export const allocationRecommendRequestSchema = z
  .object({
    mode: z.enum(['baseline_heuristic', 'min_cost_equity']).default('baseline_heuristic'),
    weights: z
      .object({
        priority: z.number().min(0).max(1),
        deadline: z.number().min(0).max(1),
        remoteness: z.number().min(0).max(1),
        unmetRatio: z.number().min(0).max(1),
      })
      .optional(),
    fairFloorRatio: z.number().min(0).max(1).optional(),
    minShelfBufferDays: z.number().int().min(0).max(90).optional(),
    nowIso: z.string().optional(),
    requirements: z.array(z.any()).max(2000),
    batches: z.array(z.any()).max(10000),
    pledges: z.array(z.any()).max(5000).default([]),
    zones: z.array(z.any()).max(1000),
    warehouses: z.array(z.any()).max(1000),
  })
  .strict();
