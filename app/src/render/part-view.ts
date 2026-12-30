import { Group, LineDashedMaterial, LineLoop, Mesh, ShapeGeometry } from 'three';
import type { MemberPart } from '../engine';
import { type Look, look, ringGeometry } from './marks';
import { memberShape } from './member-geometry';

/** PLACEHOLDER: plain marks for parts, until the art direction is chosen (#17). */
const COLOR = 0x26303a;
const POINTED_COLOR = 0xe0701a;
/** Pale, so that what is cut away stands out from shadows and water. */
const PALE = 0xffffff;
/** In metres. */
const DASH = { dashSize: 0.25, gapSize: 0.15 };

/**
 * Marks the parts of members that can be trimmed, on the front face. Those that are cut away show as
 * a pale shape with a dashed edge.
 */
export class PartView {
  readonly object = new Group();
  // Kept, because the renderer would have to build new ones from scratch at every change.
  private readonly plain = look(COLOR, 0);
  private readonly trimmed = dashed({ ...look(COLOR, 0), fill: look(PALE, 0.35).fill });
  private readonly pointed = look(POINTED_COLOR, 0.3);
  private readonly pointedTrimmed = dashed(look(POINTED_COLOR, 0.3));
  private parts: readonly MemberPart[] = [];
  private shown: readonly MemberPart[] = [];

  /** `pointed` are those of the parts that a press would change. */
  set(parts: readonly MemberPart[], pointed: readonly MemberPart[]): void {
    const isSame =
      parts === this.parts &&
      pointed.length === this.shown.length &&
      pointed.every((part, i) => part === this.shown[i]);
    if (isSame) return;
    this.parts = parts;
    this.shown = pointed;
    for (const child of this.object.children) (child as Mesh).geometry.dispose();
    this.object.clear();
    // The pointed ones last, so that others do not cover them.
    for (const part of parts) {
      if (!pointed.includes(part)) this.add(part, part.isTrimmed ? this.trimmed : this.plain);
    }
    for (const part of pointed) this.add(part, part.isTrimmed ? this.pointedTrimmed : this.pointed);
  }

  private add({ area }: MemberPart, { fill, line }: Look): void {
    if (fill.opacity > 0) {
      this.object.add(new Mesh(new ShapeGeometry(memberShape(area)), fill));
    }
    for (const ring of [area.outline, ...area.holes]) {
      this.object.add(new LineLoop(ringGeometry(ring), line).computeLineDistances());
    }
  }
}

function dashed({ fill, line }: Look): Look {
  const { color, transparent, depthTest, toneMapped } = line;
  line.dispose();
  return {
    fill,
    line: new LineDashedMaterial({ color, transparent, depthTest, toneMapped, ...DASH }),
  };
}
