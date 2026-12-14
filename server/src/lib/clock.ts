export interface ClockAdvanceInput {
  minutes?: number;
  hours?: number;
  days?: number;
  ms?: number;
}

export interface ClockState {
  mode: 'system' | 'fake';
  now: string;
  fakeClockEnabled: boolean;
}

/**
 * Deterministic ClockProvider abstraction (FR-2.03, AC-2.1, NFR-07).
 * Uses real system time in production and allows controlled simulated time
 * in development/test environments when Fake Clock is enabled.
 */
class ClockProvider {
  private simulatedNowMs: number | null = null;

  public isFakeClockAllowed(): boolean {
    if (process.env.NODE_ENV === 'production') {
      return false;
    }
    if (process.env.ENABLE_FAKE_CLOCK === 'false') {
      return false;
    }
    return process.env.ENABLE_FAKE_CLOCK === 'true' || process.env.NODE_ENV === 'test';
  }

  public now(): Date {
    if (this.simulatedNowMs !== null && this.isFakeClockAllowed()) {
      return new Date(this.simulatedNowMs);
    }
    return new Date();
  }

  public set(timestamp: string | Date): Date {
    if (!this.isFakeClockAllowed()) {
      throw new Error('ERR_FAKE_CLOCK_DISABLED: Fake clock is disabled in production.');
    }
    const parsed = timestamp instanceof Date ? timestamp : new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error('ERR_VALIDATION_FAILED: Invalid timestamp supplied to fake clock.');
    }
    this.simulatedNowMs = parsed.getTime();
    return new Date(this.simulatedNowMs);
  }

  public advance(delta: ClockAdvanceInput): Date {
    if (!this.isFakeClockAllowed()) {
      throw new Error('ERR_FAKE_CLOCK_DISABLED: Fake clock is disabled in production.');
    }
    const baseMs = this.simulatedNowMs ?? Date.now();
    const deltaMs =
      (delta.ms ?? 0) +
      (delta.minutes ?? 0) * 60_000 +
      (delta.hours ?? 0) * 3_600_000 +
      (delta.days ?? 0) * 86_400_000;

    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new Error('ERR_VALIDATION_FAILED: Clock advance duration must be a non-negative number.');
    }

    this.simulatedNowMs = baseMs + deltaMs;
    return new Date(this.simulatedNowMs);
  }

  public reset(): Date {
    this.simulatedNowMs = null;
    return new Date();
  }

  public getState(): ClockState {
    const allowed = this.isFakeClockAllowed();
    const isFake = allowed && this.simulatedNowMs !== null;
    return {
      mode: isFake ? 'fake' : 'system',
      now: this.now().toISOString(),
      fakeClockEnabled: allowed,
    };
  }
}

export const clock = new ClockProvider();
