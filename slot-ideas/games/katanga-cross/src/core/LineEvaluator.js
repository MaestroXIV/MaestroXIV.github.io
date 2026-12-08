/* JS mirror of math/katanga_cross.py evaluate()/line_pay(). Used by LocalEngine (demo mode)
 * and by the presentation layer to derive highlight positions. Must stay bit-exact with Python:
 * same wild rule (leading wilds, scatter blocks, pure-wild run paid with wild table if larger,
 * highest option wins), same scatter rule (count anywhere, one combo per spin). */
import { Config } from './Config.js';

/** face: array of 5 reels, each an array of 3 symbol ids top→bottom (server payload shape). */
export class LineEvaluator {
  constructor(config = Config) {
    this.c = config;
    this.wild = config.wild;
    this.scatter = config.scatter;
  }

  /** payline: 5 symbol ids left→right → {symbol, k, pay} (pay × total bet). */
  linePay(payline) {
    const pm = this.c.paytable;
    const n = payline.length;
    let wildRun = 0;
    while (wildRun < n && payline[wildRun] === this.wild) wildRun++;

    let symbol, k;
    if (wildRun === n) {
      symbol = this.wild; k = n;
    } else {
      symbol = payline[wildRun];
      if (symbol === this.scatter) { symbol = this.wild; k = wildRun; }
      else {
        k = wildRun + 1;
        for (let i = wildRun + 1; i < n; i++) {
          const s = payline[i];
          if (s !== symbol && s !== this.wild) break;
          k++;
        }
      }
    }
    let pay = k >= 1 ? pm[symbol][k - 1] : 0;
    let bestSym = symbol, bestK = k;
    if (wildRun > 0 && pm[this.wild][wildRun - 1] > pay) {
      bestSym = this.wild; bestK = wildRun; pay = pm[this.wild][wildRun - 1];
    }
    return { symbol: bestSym, k: bestK, pay };
  }

  /** → { win, lineWins:[{line,symbol,k,pay,positions:[[row,reel],...]}], scatter:{count,pay,positions}, fsTriggered } */
  evaluate(face) {
    const lineWins = [];
    let win = 0;
    this.c.lines.forEach((line, idx) => {
      const payline = line.rows.map((row, reel) => face[reel][row]);
      const { symbol, k, pay } = this.linePay(payline);
      if (pay !== 0) {
        win += pay;
        lineWins.push({
          line: idx + 1, symbol, k, pay,
          positions: line.rows.slice(0, k).map((row, reel) => [row, reel]),
        });
      }
    });
    const positions = [];
    face.forEach((reel, r) => reel.forEach((s, row) => { if (s === this.scatter) positions.push([row, r]); }));
    const count = positions.length;
    const scatterPay = this.c.scatterPay[Math.min(count, 5)];
    win += scatterPay;
    return {
      win,
      lineWins,
      scatter: { count, pay: scatterPay, positions },
      fsTriggered: this.c.freeSpins[Math.min(count, 5)],
    };
  }

  /** Win tier name for a round win expressed in × total bet, or null. */
  tier(multiple) {
    const t = this.c.winTiers;
    if (multiple >= t.super) return 'super';
    if (multiple >= t.mega) return 'mega';
    if (multiple >= t.big) return 'big';
    return null;
  }
}
