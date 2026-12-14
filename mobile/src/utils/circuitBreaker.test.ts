import { CircuitBreaker, CircuitState } from './circuitBreaker';

describe('CircuitBreaker', () => {
  it('starts CLOSED', () => {
    const cb = new CircuitBreaker('test');
    expect(cb.getState()).toBe(CircuitState.CLOSED);
  });

  it('opens after failures exceed threshold', async () => {
    const cb = new CircuitBreaker('failures', 3, 1, 1000);
    for (let i = 0; i < 3; i++) {
      await expect(cb.execute(async () => {
        throw new Error('boom');
      })).rejects.toThrow('boom');
    }
    expect(cb.getState()).toBe(CircuitState.OPEN);
  });

  it('fails fast when OPEN', async () => {
    const cb = new CircuitBreaker('fast-fail', 1, 1, 60_000);
    await expect(cb.execute(async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(cb.getState()).toBe(CircuitState.OPEN);
    await expect(cb.execute(async () => 'ok')).rejects.toThrow('is OPEN');
  });

  it('resets and closes after recovery', async () => {
    const cb = new CircuitBreaker('recover', 1, 1, 50);
    await expect(cb.execute(async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');

    await new Promise(r => setTimeout(r, 100));
    const result = await cb.execute(async () => 'recovered');
    expect(result).toBe('recovered');
    expect(cb.getState()).toBe(CircuitState.CLOSED);
  });

  it('manual reset closes the breaker', async () => {
    const cb = new CircuitBreaker('manual', 1, 1, 60_000);
    await expect(cb.execute(async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(cb.getState()).toBe(CircuitState.OPEN);

    cb.reset();
    expect(cb.getState()).toBe(CircuitState.CLOSED);
    const result = await cb.execute(async () => 'ok');
    expect(result).toBe('ok');
  });
  it('reports current breaker statistics', async () => {
    const cb = new CircuitBreaker('stats', 2, 1, 1000);

    await expect(cb.execute(async () => { throw new Error('first failure'); })).rejects.toThrow('first failure');
    const afterFailure = cb.getStats();
    expect(afterFailure.failures).toBe(1);
    expect(afterFailure.successes).toBe(0);
    expect(afterFailure.lastFailureTime).toBeGreaterThan(0);
    expect(afterFailure.state).toBe(CircuitState.CLOSED);

    await expect(cb.execute(async () => 'ok')).resolves.toBe('ok');
    const afterSuccess = cb.getStats();
    expect(afterSuccess.failures).toBe(0);
    expect(afterSuccess.lastFailureTime).toBe(0);
    expect(afterSuccess.lastSuccessTime).toBeGreaterThan(0);
    expect(afterSuccess.state).toBe(CircuitState.CLOSED);
  });

  it('requires the configured number of successful half-open probes', async () => {
    const cb = new CircuitBreaker('two-probes', 1, 2, 1);
    await expect(cb.execute(async () => { throw new Error('open'); })).rejects.toThrow('open');

    await new Promise(resolve => setTimeout(resolve, 5));
    await expect(cb.execute(async () => 'probe-one')).resolves.toBe('probe-one');
    expect(cb.getState()).toBe(CircuitState.HALF_OPEN);

    await expect(cb.execute(async () => 'probe-two')).resolves.toBe('probe-two');
    expect(cb.getState()).toBe(CircuitState.CLOSED);
  });

});
