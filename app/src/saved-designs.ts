import type { CurveType, GroundMaterial, MaterialId, Placement, Structure } from './engine';

/** The 1 is the version of what is saved. */
const DESIGN = 'bridge-horizons.design.1.';
const LAST = 'bridge-horizons.scenario.1';

/** The player's latest design for each scenario, and which scenario they were in, on their device. */
export class SavedDesigns {
  private readonly storage: () => Pick<Storage, 'getItem' | 'setItem'>;
  private saved: Structure | null = null;

  /** `storage` may throw, as `localStorage` does where it is blocked. Then nothing is kept. */
  constructor(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = storage;
  }

  /** The id of the scenario that was entered last, or null. */
  get lastScenario(): string | null {
    return this.read(LAST);
  }

  /** Returns the design that was left in this scenario, or null if there is none to go on with. */
  enter(scenario: string): Structure | null {
    this.write(LAST, scenario);
    const design = parseStructure(this.read(DESIGN + scenario));
    return design && design.members.length > 0 ? design : null;
  }

  /** Cheap to repeat with the same structure. */
  save(scenario: string, structure: Structure): void {
    if (structure === this.saved) return;
    this.saved = structure;
    this.write(DESIGN + scenario, JSON.stringify(structure));
  }

  private read(key: string): string | null {
    try {
      return this.storage().getItem(key);
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      this.storage().setItem(key, value);
    } catch {
      // Full or blocked. The design is still there until the page closes.
    }
  }
}

/**
 * Reads a saved structure, or gives null if it is damaged. Only the core can tell whether it is
 * possible.
 */
export function parseStructure(text: string | null): Structure | null {
  try {
    const saved: Structure | null = JSON.parse(text ?? 'null');
    if (!saved) return null;
    const isWhole =
      Array.isArray(saved.joints) &&
      saved.joints.every(
        ({ between, near, joint }) => between.length === 2 && isPoint(near) && joint.type,
      ) &&
      (saved.trims ?? []).every(
        ({ member, inside, beside, nth, of, among = [] }) =>
          [member, nth, of].every(Number.isInteger) &&
          Array.isArray(inside) &&
          Array.isArray(beside) &&
          among.every(
            ({ crossings, onLeft }) =>
              crossings
                .flat()
                .every(
                  ({ along, across, turn, past, isRound }) =>
                    [along, across, turn, past].every(Number.isFinite) &&
                    typeof isRound === 'boolean',
                ) && Array.isArray(onLeft),
          ),
      ) &&
      saved.members.every(
        ({ material, curve, stations, placement = 'centred' }) =>
          material in MATERIALS &&
          curve in CURVES &&
          placement in PLACEMENTS &&
          stations.length > 0 &&
          stations.every(({ position, height }) => isPoint(position) && Number.isFinite(height)),
      );
    return isWhole ? saved : null;
  } catch {
    // Not JSON, or something is missing.
    return null;
  }
}

const MATERIALS: Record<Exclude<MaterialId, GroundMaterial>, true> = {
  steel: true,
  concrete: true,
  timber: true,
  cable: true,
};
const CURVES: Record<Exclude<CurveType, 'layer'>, true> = {
  straight: true,
  smooth: true,
  circle: true,
  oval: true,
  triangle: true,
  hexagon: true,
  octagon: true,
};
const PLACEMENTS: Record<Placement, true> = { centred: true, left: true, right: true };

function isPoint({ x, y }: { x: number; y: number }): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}
