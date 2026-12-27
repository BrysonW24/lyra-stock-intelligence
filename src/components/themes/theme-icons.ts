import { Atom, BrainCircuit, Bot, Cpu, Gem, Network, Orbit, Rocket, Shield, ShieldCheck, Sun, Zap, type LucideIcon } from 'lucide-react';

/** Each theme's own small icon, the one its tile has on Themes, so a theme looks the same wherever it is named. */
const ICONS: Record<string, LucideIcon> = {
  'agi-infrastructure': BrainCircuit, 'space-economy': Rocket, 'power-grid': Zap,
  'nuclear-uranium': Atom, semiconductors: Cpu, 'critical-minerals': Gem,
  'defence-drones': Shield, 'robotics-automation': Bot, cybersecurity: ShieldCheck,
  'quantum-computing': Orbit, 'fusion-energy': Sun,
};

/** A theme's icon by its slug. A theme added later has the plain network until it is given one. */
export const themeIcon = (slug: string): LucideIcon => ICONS[slug] ?? Network;
