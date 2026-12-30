import type { MemberStyle } from '../editor';
import { PlacingTool } from './placing-tool';
import type { ToolOptions } from './tool';

/** Draws a new member, point by point. */
export class BuildTool extends PlacingTool {
  private readonly currentStyle: () => MemberStyle;

  constructor(options: ToolOptions, style: () => MemberStyle) {
    super(options);
    this.currentStyle = style;
  }

  protected get style(): MemberStyle {
    return this.currentStyle();
  }

  protected get height(): number {
    return this.options.height;
  }

  protected get gridStep(): number {
    return this.options.gridStep;
  }
}
