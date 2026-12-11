import type { GameModeConfig } from '@shared/GameModeConfig';

/** Stamina-style energy: spending pauses regeneration briefly. */
export class ArcReactorEnergy {
  current: number;
  private delay = 0;
  private readonly cfg: GameModeConfig['reactor'];

  constructor(cfg: GameModeConfig['reactor']) {
    this.cfg = cfg;
    this.current = cfg.capacity;
  }

  get fraction(): number {
    return this.current / this.cfg.capacity;
  }

  get canActivate(): boolean {
    return this.current >= this.cfg.minToActivate;
  }

  spend(amount: number): void {
    this.current = Math.max(0, this.current - amount);
    this.delay = this.cfg.regenDelay;
  }

  refill(): void {
    this.current = this.cfg.capacity;
    this.delay = 0;
  }

  update(dt: number): void {
    if (this.delay > 0) this.delay -= dt;
    else this.current = Math.min(this.cfg.capacity, this.current + this.cfg.regenPerSecond * dt);
  }
}
