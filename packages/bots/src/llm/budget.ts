export interface TokenBudget {
  remaining(day: string): Promise<number>;
  consume(day: string, inputTokens: number, outputTokens: number): Promise<void>;
}

export interface LlmGate {
  humansSeated: boolean;
  byteRunActive: boolean;
  spectators: number;
}

export const llmAllowed = (gate: LlmGate): boolean => gate.humansSeated || gate.byteRunActive || gate.spectators > 0;

export const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

export class MemoryBudget implements TokenBudget {
  readonly used = new Map<string, { input: number; output: number; calls: number }>();
  constructor(private readonly cap: number) {}
  async remaining(day: string): Promise<number> {
    const u = this.used.get(day);
    return this.cap - (u ? u.input + u.output : 0);
  }
  async consume(day: string, input: number, output: number): Promise<void> {
    const u = this.used.get(day) ?? { input: 0, output: 0, calls: 0 };
    this.used.set(day, { input: u.input + input, output: u.output + output, calls: u.calls + 1 });
  }
}
