import type { Card } from "../cards.js";
import type { Rng } from "../rng.js";
import { evaluate } from "./eval.js";

function deckWithout(known: readonly Card[]): Card[] {
  const k = new Set(known);
  const out: Card[] = [];
  for (let i = 0; i < 52; i++) if (!k.has(i)) out.push(i);
  return out;
}

function scoreBoard(holes: readonly (readonly Card[])[], board: readonly Card[], win: number[]): void {
  let best = -1;
  let winners: number[] = [];
  holes.forEach((h, i) => {
    const sc = evaluate([...h, ...board]);
    if (sc > best) {
      best = sc;
      winners = [i];
    } else if (sc === best) winners.push(i);
  });
  for (const w of winners) win[w]! += 1 / winners.length;
}

export function equityExact(holes: readonly (readonly Card[])[], board: readonly Card[]): number[] {
  const deck = deckWithout([...board, ...holes.flat()]);
  const need = 5 - board.length;
  const win = new Array<number>(holes.length).fill(0);
  let n = 0;
  const rec = (start: number, cur: Card[]): void => {
    if (cur.length === need) {
      scoreBoard(holes, [...board, ...cur], win);
      n += 1;
      return;
    }
    for (let i = start; i < deck.length; i++) {
      cur.push(deck[i]!);
      rec(i + 1, cur);
      cur.pop();
    }
  };
  rec(0, []);
  return win.map((w) => w / n);
}

export function equityMonteCarlo(holes: readonly (readonly Card[])[], board: readonly Card[], iters: number, rng: Rng): number[] {
  const deck = deckWithout([...board, ...holes.flat()]);
  const need = 5 - board.length;
  const win = new Array<number>(holes.length).fill(0);
  const pick = deck.slice();
  for (let n = 0; n < iters; n++) {
    for (let i = 0; i < need; i++) {
      const j = i + rng.int(pick.length - i);
      const t = pick[i]!;
      pick[i] = pick[j]!;
      pick[j] = t;
    }
    scoreBoard(holes, [...board, ...pick.slice(0, need)], win);
  }
  return win.map((w) => w / iters);
}

export function equity(holes: readonly (readonly Card[])[], board: readonly Card[], rng: Rng, iters = 1500): number[] {
  if (holes.length < 2) return holes.map(() => 1);
  if (board.length >= 3) return equityExact(holes, board);
  return equityMonteCarlo(holes, board, iters, rng);
}

export function equityVsRandom(hole: readonly Card[], board: readonly Card[], opponents: number, iters: number, rng: Rng): number {
  const deck = deckWithout([...hole, ...board]);
  const need = 5 - board.length;
  let w = 0;
  const pick = deck.slice();
  const draws = need + opponents * 2;
  for (let n = 0; n < iters; n++) {
    for (let i = 0; i < draws; i++) {
      const j = i + rng.int(pick.length - i);
      const t = pick[i]!;
      pick[i] = pick[j]!;
      pick[j] = t;
    }
    const bd = [...board, ...pick.slice(0, need)];
    const me = evaluate([...hole, ...bd]);
    let lose = false;
    let ties = 0;
    for (let o = 0; o < opponents; o++) {
      const sc = evaluate([pick[need + o * 2]!, pick[need + o * 2 + 1]!, ...bd]);
      if (sc > me) {
        lose = true;
        break;
      }
      if (sc === me) ties += 1;
    }
    if (!lose) w += 1 / (ties + 1);
  }
  return w / iters;
}
