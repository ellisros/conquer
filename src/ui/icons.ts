import { Anchor, Atom, Bomb, Boxes, Building2, Castle, Crosshair, Factory, Flame, GraduationCap, Hospital, Landmark, Medal, Pickaxe, Plane, Pyramid, Radar, Radiation, RadioTower, Rocket, Satellite, Shield, Ship, Sparkles, Split, Store, Tent, Wheat, Zap, ZapOff } from 'lucide-react'
import type { BuildingType, Weapon } from '../sim/types'

type Icon = typeof Anchor
export const ICON: Record<BuildingType, Icon> = {
  city: Building2, factory: Factory, port: Anchor, post: Shield, barracks: Tent, sam: Radar, silo: Rocket,
  farm: Wheat, market: Store, bank: Landmark, university: GraduationCap, hospital: Hospital, fortress: Castle, shipyard: Ship, plant: Zap, hq: Medal, radar: RadioTower, monument: Pyramid, arsenal: Boxes,
}
export const WICON: Record<Weapon, Icon> = {
  strike: Crosshair, atom: Radiation, hydrogen: Bomb, cluster: Sparkles, buster: Pickaxe, emp: ZapOff, neutron: Atom, fire: Flame, airdrop: Plane, laser: Satellite, mirv: Split,
}
