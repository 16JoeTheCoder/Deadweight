import type { Scene } from '@babylonjs/core';
import { AdvancedDynamicTexture, Control, Rectangle, TextBlock } from '@babylonjs/gui';

export interface HudState {
  energy: number;
  canActivate: boolean;
  health: number;
  status: string[];
}

const HELP =
  'Click to lock mouse | WASD move  Shift sprint  Space jump  LMB fire  R reload  V kick  G drop\n' +
  'F tap = launch / hold = recall   T camera | F1-F4 limbs  F5 head  F6 plate  F7 props  F8 reset  H take hit';

export class ArcReactorHud {
  private fill: Rectangle;
  private label: TextBlock;
  private status: TextBlock;

  constructor(scene: Scene) {
    const ui = AdvancedDynamicTexture.CreateFullscreenUI('hud', true, scene);
    const text = (size: number) => {
      const t = new TextBlock();
      t.color = '#dff';
      t.fontSize = size;
      t.fontFamily = 'monospace';
      t.outlineWidth = 3;
      t.outlineColor = '#000';
      ui.addControl(t);
      return t;
    };

    const help = text(13);
    help.text = HELP;
    help.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    help.paddingTop = 10;

    this.status = text(14);
    this.status.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.status.textVerticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.status.paddingTop = 60;
    this.status.paddingLeft = 12;

    text(22).text = '+';

    const bar = new Rectangle();
    bar.width = '320px';
    bar.height = '20px';
    bar.thickness = 2;
    bar.color = '#7ef';
    bar.background = '#0008';
    bar.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    bar.top = '-30px';
    ui.addControl(bar);
    this.fill = new Rectangle();
    this.fill.thickness = 0;
    this.fill.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    bar.addControl(this.fill);
    this.label = new TextBlock();
    this.label.color = '#fff';
    this.label.fontSize = 12;
    this.label.outlineWidth = 2;
    this.label.outlineColor = '#000';
    bar.addControl(this.label);
  }

  update(state: HudState): void {
    this.fill.width = Math.max(0, Math.min(1, state.energy));
    this.fill.background = state.canActivate ? '#2cd5ff' : '#a33';
    this.label.text = `ARC REACTOR ${Math.round(state.energy * 100)}%   HP ${Math.ceil(state.health)}`;
    this.status.text = state.status.join('\n');
  }
}
