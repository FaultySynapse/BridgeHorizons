import { Group, type Mesh } from 'three';
import { type Dress, grouped, type Surface } from './pieces';
import { bothSides, type Look, StudView } from './surfaces';
import { type Triangles, trianglesOf } from './triangles';

/** Draws what a bridge is made of, where it was built. */
export class DressedView {
  readonly object = new Group();
  private studs: StudView | null = null;
  private parts: { surface: Surface; member: number; made: Triangles }[] = [];
  private readonly solids = new Group();

  constructor() {
    this.object.add(this.solids);
  }

  /** `lookOf` tells how to show what belongs to a member, by its index. */
  set({ pieces, studs }: Dress, lookOf: (member: number) => Look): void {
    this.parts = pieces.map((piece) => ({
      surface: piece.surface,
      member: piece.members[0],
      made: trianglesOf(piece),
    }));
    if (this.studs) {
      this.object.remove(this.studs.object);
      this.studs.dispose();
    }
    this.studs = new StudView(studs);
    this.object.add(this.studs.object);
    this.show(lookOf);
  }

  /** Changes only how members are shown. */
  show(lookOf: (member: number) => Look): void {
    for (const mesh of this.solids.children) (mesh as Mesh).geometry.dispose();
    this.solids.clear();
    // Drawn in as few goes as possible.
    const groups = grouped(this.parts, ({ surface, member }) => `${surface} ${lookOf(member)}`);
    for (const some of groups.values()) {
      const [first] = some;
      if (!first) continue;
      const parts = some.map(({ made }) => made);
      this.solids.add(...bothSides(parts, first.surface, lookOf(first.member)));
    }
  }
}
