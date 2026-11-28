/**
 * A token bucket: `perMinute` calls a minute, refilled evenly, at most a
 * minute's worth saved up. A call that finds it empty waits its turn, in
 * order.
 */
export class TokenBucket {
  readonly #perMinute: number;
  readonly #waiting: (() => void)[] = [];
  #tokens: number;
  #filledAt = Date.now();
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(perMinute: number) {
    this.#perMinute = perMinute;
    this.#tokens = perMinute;
  }

  take(): Promise<void> {
    return new Promise((resolve) => {
      this.#waiting.push(resolve);
      this.#drain();
    });
  }

  #refill() {
    const now = Date.now();
    this.#tokens = Math.min(
      this.#perMinute,
      this.#tokens + ((now - this.#filledAt) * this.#perMinute) / 60_000,
    );
    this.#filledAt = now;
  }

  #drain() {
    this.#refill();
    while (this.#waiting.length > 0 && this.#tokens >= 1) {
      this.#tokens -= 1;
      this.#waiting.shift()?.();
    }
    if (this.#waiting.length > 0 && this.#timer === undefined) {
      const wait = Math.ceil(((1 - this.#tokens) * 60_000) / this.#perMinute);
      this.#timer = setTimeout(() => {
        this.#timer = undefined;
        this.#drain();
      }, wait);
    }
  }
}
