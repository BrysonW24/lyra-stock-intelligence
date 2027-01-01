import {
  Briefcase, Building2, Car, CircuitBoard, Clapperboard, Code, Cog, Coins, Cpu, Factory, Fuel, Gauge, HardHat, HeartPulse, Landmark, Layers,
  Microscope, Pickaxe, Pill, Plane, PlugZap, RadioTower, Stethoscope, Store, TestTubes, Ticket, Truck, Umbrella, Utensils, Warehouse, Wheat, type LucideIcon,
} from 'lucide-react';
import type { Reason } from '@/components/ScreenKit';
import { kindBySlug } from '@/lib/emerging-winner/industries';

const ICONS: Record<string, LucideIcon> = {
  semiconductors: Cpu, software: Code, medicines: Pill, 'medical-devices': Stethoscope, 'health-care': HeartPulse, aerospace: Plane,
  electronics: CircuitBoard, vehicles: Car, machinery: Cog, instruments: Gauge, 'oil-and-gas': Fuel, mining: Pickaxe, utilities: PlugZap,
  telecoms: RadioTower, transport: Truck, banks: Landmark, insurance: Umbrella, property: Building2, finance: Coins, retail: Store,
  wholesale: Warehouse, construction: HardHat, farming: Wheat, food: Utensils, chemicals: TestTubes, materials: Layers, media: Clapperboard,
  leisure: Ticket, research: Microscope, services: Briefcase,
};

/** A name's industry among the tags on its row, by its own icon, for a name in no Lyra theme. Nothing where the SEC gave none. */
export function kindMark(slug: string | null): Exclude<Reason, string> | undefined {
  const kind = kindBySlug(slug);
  return kind && { short: kind.label, long: `Industry: ${kind.label}`, icon: ICONS[kind.slug] ?? Factory };
}
