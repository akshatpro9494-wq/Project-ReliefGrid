import type { ResourceCatalogItem, ResourceCategory } from './types';

export const RESOURCE_CATALOG: ResourceCatalogItem[] = [
  {
    resourceId: 'res_water_1l',
    category: 'drinking_water',
    name: 'Potable Drinking Water',
    nameHi: 'पीने का स्वच्छ पानी',
    baseUnit: 'liter',
    baseUnitHi: 'लीटर',
    allowedUnits: [
      { unit: 'liter', label: 'Liter (L)', labelHi: 'लीटर', multiplierToBase: 1 },
      { unit: 'bottle_1l', label: '1L Bottle', labelHi: '1L बोतल', multiplierToBase: 1 },
      { unit: 'case_12l', label: 'Case (12×1L)', labelHi: 'केस (12×1L)', multiplierToBase: 12 },
      { unit: 'jerrycan_20l', label: '20L Jerrycan', labelHi: '20L जेरीकेन', multiplierToBase: 20 },
    ],
    isPerishable: true,
    requiresMedicalAuth: false,
    isDiscrete: false,
    unitWeightKg: 1,
    active: true,
  },
  {
    resourceId: 'res_food_pkt',
    category: 'packaged_food',
    name: 'Ready-to-Eat Food Packets',
    nameHi: 'तैयार खाद्य पैकेट',
    baseUnit: 'packet',
    baseUnitHi: 'पैकेट',
    allowedUnits: [
      { unit: 'packet', label: 'Packet', labelHi: 'पैकेट', multiplierToBase: 1 },
      { unit: 'carton_20', label: 'Carton (20 pkts)', labelHi: 'कार्टन (20 पैकेट)', multiplierToBase: 20 },
      { unit: 'family_kit_10', label: 'Family Ration (10 pkts)', labelHi: 'परिवार राशन (10)', multiplierToBase: 10 },
    ],
    isPerishable: true,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 0.65,
    active: true,
  },
  {
    resourceId: 'res_hygiene_kit',
    category: 'hygiene',
    name: 'Family Hygiene & Dignity Kit',
    nameHi: 'परिवार स्वच्छता किट',
    baseUnit: 'kit',
    baseUnitHi: 'किट',
    allowedUnits: [
      { unit: 'kit', label: 'Kit', labelHi: 'किट', multiplierToBase: 1 },
      { unit: 'box_10', label: 'Box (10 kits)', labelHi: 'बॉक्स (10 किट)', multiplierToBase: 10 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 1.8,
    active: true,
  },
  {
    resourceId: 'res_clothing_set',
    category: 'clothing',
    name: 'Emergency Clothing Set',
    nameHi: 'आपातकालीन वस्त्र सेट',
    baseUnit: 'set',
    baseUnitHi: 'सेट',
    allowedUnits: [
      { unit: 'set', label: 'Set', labelHi: 'सेट', multiplierToBase: 1 },
      { unit: 'bale_25', label: 'Bale (25 sets)', labelHi: 'गांठ (25 सेट)', multiplierToBase: 25 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 1.2,
    active: true,
  },
  {
    resourceId: 'res_blanket_pc',
    category: 'blankets',
    name: 'Thermal Relief Blankets',
    nameHi: 'राहत कंबल',
    baseUnit: 'piece',
    baseUnitHi: 'नग',
    allowedUnits: [
      { unit: 'piece', label: 'Piece', labelHi: 'नग', multiplierToBase: 1 },
      { unit: 'bundle_10', label: 'Bundle (10 pcs)', labelHi: 'बंडल (10 नग)', multiplierToBase: 10 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 1.5,
    active: true,
  },
  {
    resourceId: 'res_tarpaulin_pc',
    category: 'shelter_materials',
    name: 'Waterproof Tarpaulin Sheet (4×6m)',
    nameHi: 'वाटरप्रूफ तिरपाल (4×6m)',
    baseUnit: 'piece',
    baseUnitHi: 'नग',
    allowedUnits: [
      { unit: 'piece', label: 'Sheet', labelHi: 'शीट', multiplierToBase: 1 },
      { unit: 'pack_5', label: 'Pack (5 sheets)', labelHi: 'पैक (5 शीट)', multiplierToBase: 5 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 3.5,
    active: true,
  },
  {
    resourceId: 'res_chlorine_tab',
    category: 'sanitation',
    name: 'Water Purification & Sanitation Kit',
    nameHi: 'जल शोधन एवं सैनिटेशन किट',
    baseUnit: 'kit',
    baseUnitHi: 'किट',
    allowedUnits: [
      { unit: 'kit', label: 'Kit', labelHi: 'किट', multiplierToBase: 1 },
      { unit: 'case_25', label: 'Case (25 kits)', labelHi: 'केस (25 किट)', multiplierToBase: 25 },
    ],
    isPerishable: true,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 0.9,
    active: true,
  },
  {
    resourceId: 'res_med_firstaid',
    category: 'medical_supplies',
    name: 'Approved Essential Medical & ORS Kit',
    nameHi: 'अनुमोदित आवश्यक चिकित्सा एवं ORS किट',
    baseUnit: 'kit',
    baseUnitHi: 'किट',
    allowedUnits: [
      { unit: 'kit', label: 'Kit', labelHi: 'किट', multiplierToBase: 1 },
      { unit: 'crate_10', label: 'Crate (10 kits)', labelHi: 'क्रेट (10 किट)', multiplierToBase: 10 },
    ],
    isPerishable: true,
    requiresMedicalAuth: true,
    isDiscrete: true,
    unitWeightKg: 2.2,
    active: true,
  },
  {
    resourceId: 'res_transport_trip',
    category: 'transport_capacity',
    name: 'Authorized Truck / Boat Dispatch Trip',
    nameHi: 'अधिकृत ट्रक / नाव परिवहन ट्रिप',
    baseUnit: 'vehicle_trip',
    baseUnitHi: 'ट्रिप',
    allowedUnits: [
      { unit: 'vehicle_trip', label: 'Vehicle Trip', labelHi: 'वाहन ट्रिप', multiplierToBase: 1 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 0,
    active: true,
  },
  {
    resourceId: 'res_solar_lantern',
    category: 'logistical_equipment',
    name: 'Solar Emergency Lantern & Power Pack',
    nameHi: 'सोलर आपातकालीन लालटेन',
    baseUnit: 'unit',
    baseUnitHi: 'यूनिट',
    allowedUnits: [
      { unit: 'unit', label: 'Unit', labelHi: 'यूनिट', multiplierToBase: 1 },
      { unit: 'box_6', label: 'Box (6 units)', labelHi: 'बॉक्स (6 यूनिट)', multiplierToBase: 6 },
    ],
    isPerishable: false,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 0.8,
    active: true,
  },
  {
    resourceId: 'res_baby_care',
    category: 'other_approved',
    name: 'Infant & Elderly Essential Care Pack',
    nameHi: 'शिशु एवं वरिष्ठ नागरिक देखभाल पैक',
    baseUnit: 'pack',
    baseUnitHi: 'पैक',
    allowedUnits: [
      { unit: 'pack', label: 'Pack', labelHi: 'पैक', multiplierToBase: 1 },
      { unit: 'carton_8', label: 'Carton (8 packs)', labelHi: 'कार्टन (8 पैक)', multiplierToBase: 8 },
    ],
    isPerishable: true,
    requiresMedicalAuth: false,
    isDiscrete: true,
    unitWeightKg: 1.6,
    active: true,
  },
];

export const CATALOG_BY_ID: Record<string, ResourceCatalogItem> = Object.fromEntries(
  RESOURCE_CATALOG.map((item) => [item.resourceId, item])
);

export const CATEGORY_LABELS: Record<ResourceCategory, { en: string; hi: string }> = {
  drinking_water: { en: 'Drinking Water', hi: 'पेयजल' },
  packaged_food: { en: 'Packaged Food', hi: 'पैकेटबंद भोजन' },
  hygiene: { en: 'Hygiene Supplies', hi: 'स्वच्छता सामग्री' },
  clothing: { en: 'Clothing', hi: 'वस्त्र' },
  blankets: { en: 'Blankets', hi: 'कंबल' },
  shelter_materials: { en: 'Shelter Materials', hi: 'आश्रय सामग्री' },
  sanitation: { en: 'Sanitation', hi: 'सैनिटेशन' },
  medical_supplies: { en: 'Approved Medical', hi: 'अनुमोदित चिकित्सा' },
  transport_capacity: { en: 'Transport Capacity', hi: 'परिवहन क्षमता' },
  logistical_equipment: { en: 'Logistical Equipment', hi: 'लॉजिस्टिक उपकरण' },
  other_approved: { en: 'Other Approved', hi: 'अन्य अनुमोदित' },
};

export interface NormalizationResult {
  ok: true;
  normalizedQty: number;
  baseUnit: string;
  multiplier: number;
}

export interface NormalizationError {
  ok: false;
  code: 'UNKNOWN_RESOURCE' | 'INCOMPATIBLE_UNIT' | 'INVALID_QUANTITY';
  message: string;
}

/**
 * ALG-002: Strictly normalizes incoming quantity into canonical baseUnit.
 * Prevents incompatible units from ever being combined.
 */
export function normalizeQuantity(
  resourceId: string,
  qty: number,
  unit: string
): NormalizationResult | NormalizationError {
  if (!Number.isFinite(qty) || qty <= 0) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: 'Quantity must be a positive finite number.',
    };
  }
  const item = CATALOG_BY_ID[resourceId];
  if (!item || !item.active) {
    return {
      ok: false,
      code: 'UNKNOWN_RESOURCE',
      message: `Unknown or inactive resource '${resourceId}'.`,
    };
  }
  const allowed = item.allowedUnits.find((u) => u.unit === unit);
  if (!allowed) {
    return {
      ok: false,
      code: 'INCOMPATIBLE_UNIT',
      message: `Unit '${unit}' is incompatible with '${item.name}' (base: ${item.baseUnit}). Allowed: ${item.allowedUnits.map((u) => u.unit).join(', ')}.`,
    };
  }
  const raw = qty * allowed.multiplierToBase;
  const normalizedQty = item.isDiscrete ? Math.floor(raw) : Math.round(raw * 1000) / 1000;
  if (normalizedQty <= 0) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: `Normalized discrete quantity must be at least 1 ${item.baseUnit}.`,
    };
  }
  return {
    ok: true,
    normalizedQty,
    baseUnit: item.baseUnit,
    multiplier: allowed.multiplierToBase,
  };
}

export function assertCompatibleUnits(resourceA: string, unitA: string, resourceB: string, unitB: string): boolean {
  if (resourceA !== resourceB) return false;
  const item = CATALOG_BY_ID[resourceA];
  if (!item) return false;
  return unitA === item.baseUnit && unitB === item.baseUnit;
}
