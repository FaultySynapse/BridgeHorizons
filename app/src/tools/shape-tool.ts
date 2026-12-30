import type { MemberStyle } from '../editor';
import { PlacingTool } from './placing-tool';
import type { ToolOptions } from './tool';

/**
 * Adds a ready-made shape. PLACEHOLDER: one press places a circle. The core has other shapes, which
 * nothing offers yet (#158).
 */
export class ShapeTool extends PlacingTool {
  private readonly currentStyle: () => MemberStyle;

  constructor(options: ToolOptions, style: () => MemberStyle) {
    super(options);
    this.currentStyle = style;
  }

  protected get style(): MemberStyle {
    return { ...this.currentStyle(), curve: 'circle' };
  }

  protected get height(): number {
    return this.options.circle.size;
  }

  protected get gridStep(): number {
    return this.options.circle.gridStep;
  }
}
