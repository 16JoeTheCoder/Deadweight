// Short typed messages between friends in a room: only if switched on in the settings, on Enter, one line.
import { SAY } from '@shared/lobby';
import type { Input } from './input';
import { settings } from './settings';

export class Chat {
  private readonly box = Object.assign(document.createElement('input'), { className: 'chatline', hidden: true, maxLength: SAY });
  /** Whether there is anybody to write to; what is sent. */
  can: () => boolean = () => false;
  onSend: (text: string) => void = () => {};
  constructor(input: Input) {
    this.box.setAttribute('aria-label', 'Message');
    document.querySelector('#hud')!.append(this.box);
    window.addEventListener('keydown', (e) => {
      if (this.box.hidden) {
        if (e.code !== 'Enter' || e.repeat || !settings.chat || !input.active || !this.can()) return;
        e.preventDefault(); e.stopImmediatePropagation(); input.clear(); this.box.hidden = false; this.box.value = ''; this.box.focus();
        return;
      }
      // While writing, no key does anything else.
      e.stopImmediatePropagation();
      if (e.code === 'Enter' && this.box.value.trim()) this.onSend(this.box.value);
      if (e.code === 'Enter' || e.code === 'Escape') { e.preventDefault(); this.close(); }
    }, true);
    this.box.onblur = () => this.close();
  }
  private close(): void { this.box.hidden = true; this.box.blur(); }
}
