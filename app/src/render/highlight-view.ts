import { Group, LineLoop, Mesh, ShapeGeometry } from 'three';
import type { MemberArea } from '../engine';
import { type Look, look as plainLook, ringGeometry } from './marks';
import { memberShape } from './member-geometry';

/** PLACEHOLDER: the same colour as for what is selected, until the art direction is chosen (#17). */
const COLOR = 0xe0701a;

/** Lights up what a press would select, and what that involves, on the front face. */
export class HighlightView {
  readonly object = new Group();
  // Kept, because the renderer would have to build new ones from scratch at every change.
  private readonly look: Look;
  private filled: readonly MemberArea[] = [];
  private outlined: readonly MemberArea[] = [];

  constructor(look: Look = plainLook(COLOR, 0.45)) {
    this.look = look;
  }

  /** Returns whether that is a change. */
  set(filled: readonly MemberArea[], outlined: readonly MemberArea[]): boolean {
    if (sameAreas(filled, this.filled) && sameAreas(outlined, this.outlined)) return false;
    this.filled = filled;
    this.outlined = outlined;
    for (const child of this.object.children) (child as Mesh).geometry.dispose();
    this.object.clear();
    for (const area of filled) {
      this.object.add(new Mesh(new ShapeGeometry(memberShape(area)), this.look.fill));
    }
    for (const { outline, holes } of outlined) {
      for (const ring of [outline, ...holes]) {
        this.object.add(new LineLoop(ringGeometry(ring), this.look.line));
      }
    }
    return true;
  }
}

function sameAreas(a: readonly MemberArea[], b: readonly MemberArea[]): boolean {
  return a.length === b.length && a.every((area, i) => area === b[i]);
}
