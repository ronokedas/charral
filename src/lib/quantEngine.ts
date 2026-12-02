import type {
  B3BridgeTick,
  BcbData,
  Candle5m,
  DiCurveNode,
  DiWeightedOutputs,
  DomLevelRow,
  EconomicEvent,
  ExtremosInputs,
  ExtremosOutputs,
  FiboDollarSetup,
  FiboLifecycleStatus,
  FiboStructureEvent,
  LockoutStatus,
  MacdPoint,
  MacroDiagnostic,
  MacroQuote,
  ParidadeInputs,
  ParidadeOutputs,
  PriceLevelItem,
  PtaxPreviewRow,
  ReversalTriggerState,
  SigmaBands,
  StochPoint,
  SuperDomSnapshot,
  TechnicalAnalysis,
  TimeValuePoint,
  TriggerCandleMarker,
  VtcInputs,
  VtcOutputs,
} from '../types/terminal.ts';

export function roundToHalfTick(value: number): number {
  return Math.round(value * 2) / 2;
}

export function normalizeToB3Points(spotOrPoints: number): number {
  if (!Number.isFinite(spotOrPoints) || spotOrPoints <= 0) return 0;
  // Spot FX like 5.5922 -> 5592.2; already in B3 points like 5592.2 -> unchanged
  return spotOrPoints < 100 ? Number((spotOrPoints * 1000).toFixed(1)) : Number(spotOrPoints.toFixed(1));
}

export function computeParidade(
  inputs: ParidadeInputs,
  quotes: MacroQuote[],
  bcb: BcbData
): ParidadeOutputs {
  const dolarComercialPts = Math.floor(normalizeToB3Points(inputs.dolarComercial));
  const taxaOver =
    inputs.diasUteisAno > 0
      ? Math.pow(1 + inputs.taxaDi / 100, Math.max(inputs.diasVencimentoDi, 0) / inputs.diasUteisAno) - 1
      : 0;
  const taxaOverPct = Number((taxaOver * 100).toFixed(4));

  // Paridade sobre Dólar Comercial + Over + Variação DXY (08:55 BRT)
  const paridadeCarry = dolarComercialPts * (1 + taxaOver);
  const precoJustoParidade = inputs.diaRolagem
    ? inputs.fechamentoAnteriorDol
    : roundToHalfTick(paridadeCarry * (1 + inputs.variacaoDxy / 100));

  const deltaPts = inputs.delta > 5 ? inputs.delta : precoJustoParidade * (inputs.delta / 1000);
  const maximaParidade = roundToHalfTick(precoJustoParidade + deltaPts);
  const minimaParidade = roundToHalfTick(precoJustoParidade - deltaPts);

  // Casado / FRP0 às 08h30-08h55
  const spotQuote = quotes.find((q) => q.symbol === 'USDBRL=X');
  const spotPts = spotQuote ? normalizeToB3Points(spotQuote.price) : dolarComercialPts;
  const precoJustoFrp0 = roundToHalfTick(spotPts + inputs.frp0Casado);

  // Preço Justo Externo (Prompt rule: variação DXY e inverso da cesta EUR/JPY sobre PTAX D-1)
  const dxyQ = quotes.find((q) => q.symbol === 'DX-Y.NYB');
  const eurQ = quotes.find((q) => q.symbol === 'EURUSD=X');
  const jpyQ = quotes.find((q) => q.symbol === 'JPY=X');

  const dxyVar = dxyQ ? dxyQ.changePct : inputs.variacaoDxy;
  const eurInverseVar = eurQ ? -eurQ.changePct : 0;
  const jpyVar = jpyQ ? jpyQ.changePct : 0;
  const basketVarPct = dxyVar * 0.55 + eurInverseVar * 0.3 + jpyVar * 0.15;

  const ptaxD1Pts = normalizeToB3Points(bcb.ptaxVendaD1) || inputs.fechamentoAnteriorDol;
  const precoJustoExterno = roundToHalfTick(ptaxD1Pts * (1 + basketVarPct / 100));

  return {
    diaRolagem: inputs.diaRolagem,
    taxaOverPct,
    dolarComercialPts,
    precoJustoParidade,
    maximaParidade,
    minimaParidade,
    precoJustoFrp0,
    precoJustoExterno,
  };
}

export function computePtaxPreviewsWithBands(
  rawPrevias: PtaxPreviewRow[],
  taxaOverPct: number,
  sigmaDailyPct: number
): PtaxPreviewRow[] {
  const bandRatio = Math.max(sigmaDailyPct / 100, 0.0045);
  return rawPrevias.map((row) => {
    if (row.valor === null) return row;
    const pts = normalizeToB3Points(row.valor);
    const carryPts = pts * (1 + taxaOverPct / 100);
    return {
      ...row,
      valor: Number(pts.toFixed(1)),
      maxBand: roundToHalfTick(carryPts * (1 + bandRatio * 0.85)),
      minBand: roundToHalfTick(carryPts * (1 - bandRatio * 0.85)),
    };
  });
}

export function computeExtremos(inputs: ExtremosInputs): ExtremosOutputs {
  const maxAnt = roundToHalfTick(inputs.maxAnterior);
  const minAnt = roundToHalfTick(inputs.minAnterior);
  const amplitude = Math.max(Number((maxAnt - minAnt).toFixed(1)), 10);

  // Calibrated to the mentoring spreadsheet geometry (e.g. 5619.5 / 5543.5 -> 5637.5 / 5524.5 and 5641.0 / 5521.0)
  const ext2OffsetHigh = roundToHalfTick(amplitude * 0.2368);
  const ext2OffsetLow = roundToHalfTick(amplitude * 0.25);

  const extremo2Alta = roundToHalfTick(maxAnt + ext2OffsetHigh);
  const extremo2Baixa = roundToHalfTick(minAnt - ext2OffsetLow);
  const extremo3Alta = roundToHalfTick(extremo2Alta + 3.5);
  const extremo3Baixa = roundToHalfTick(extremo2Baixa - 3.5);

  return {
    amplitudeAnterior: amplitude,
    extremo1Alta: maxAnt,
    extremo1Baixa: minAnt,
    extremo2Alta,
    extremo2Baixa,
    extremo3Alta,
    extremo3Baixa,
    degrauSetePontos: 7.0,
  };
}

export function computeVtc(inputs: VtcInputs): VtcOutputs {
  const ptaxPts = normalizeToB3Points(inputs.ptaxVista10h);
  const travaVtc = roundToHalfTick(ptaxPts + inputs.frp0FiveMin);

  // Volatility-adjusted foreign barriers (VTC)
  const diFactor = 1 + (inputs.diAnual / 100) / 252;
  const travaVtcVol = roundToHalfTick(travaVtc * diFactor);

  const sigmaLow = (inputs.deltaBaixaVol / 100) / Math.sqrt(252);
  const sigmaHigh = (inputs.deltaAltaVol / 100) / Math.sqrt(252);

  const trava0Baixa = roundToHalfTick(travaVtcVol * (1 + sigmaLow * 0.95));
  const trava0Alta = roundToHalfTick(travaVtcVol * (1 + sigmaHigh * 1.45));
  const trava1Baixa = roundToHalfTick(travaVtcVol * (1 - sigmaLow * 0.95));
  const trava1Alta = roundToHalfTick(travaVtcVol * (1 - sigmaHigh * 1.45));

  return {
    travaVtc,
    travaVtcVol,
    trava0Baixa,
    trava0Alta,
    trava1Baixa,
    trava1Alta,
  };
}

export function computeDiWeighted(
  diCurve: DiCurveNode[],
  spotRefPts: number,
  currentWdoPrice: number,
  brtHour: number
): DiWeightedOutputs {
  const totalWeight = diCurve.reduce((acc, item) => acc + Math.max(item.peso, 0), 0) || 1;
  const weightedBps =
    diCurve.reduce((acc, item) => acc + item.variacaoBps * Math.max(item.peso, 0), 0) / totalWeight;

  // Each 10 bps weighted DI shift carries roughly ~0.18% sensitivity on WDO fair value
  const impliedMovePct = (weightedBps / 100) * 0.18;
  const precoPonderadoDi = roundToHalfTick(spotRefPts * (1 + impliedMovePct / 100));
  const diferencaFechamento = Number((precoPonderadoDi - currentWdoPrice).toFixed(1));

  return {
    precoPonderadoDi,
    diferencaFechamento,
    janelaValidaAte12h: brtHour < 12,
  };
}

export function computeDailyLogVolatility20d(dailyCloses: number[]): number {
  if (dailyCloses.length < 5) return 0.78; // sensible B3 WDO fallback (~0.78% daily)
  const returns: number[] = [];
  for (let i = 1; i < dailyCloses.length; i++) {
    if (dailyCloses[i - 1] > 0 && dailyCloses[i] > 0) {
      returns.push(Math.log(dailyCloses[i] / dailyCloses[i - 1]));
    }
  }
  const slice = returns.slice(-20);
  if (slice.length < 2) return 0.78;
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (slice.length - 1);
  return Number((Math.sqrt(variance) * 100).toFixed(3));
}

export function computeSigmaBands(equilibrio: number, sigmaDailyPct: number): SigmaBands {
  const sigma = Math.max(sigmaDailyPct, 0.35) / 100;
  return {
    sigmaDailyPct,
    equilibrio: roundToHalfTick(equilibrio),
    maximaExtrema15: roundToHalfTick(equilibrio * (1 + sigma * 1.5)),
    maximaProvavel10: roundToHalfTick(equilibrio * (1 + sigma * 1.0)),
    minimaProvavel10: roundToHalfTick(equilibrio * (1 - sigma * 1.0)),
    minimaExtrema15: roundToHalfTick(equilibrio * (1 - sigma * 1.5)),
  };
}

function calcEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

function calcSMA(values: number[], period: number): (number | null)[] {
  return values.map((_, idx) => {
    if (idx < period - 1) return null;
    const slice = values.slice(idx - period + 1, idx + 1);
    return slice.reduce((a, b) => a + b, 0) / period;
  });
}

export function computeSuperDomSnapshot(
  candles: Candle5m[],
  currentPrice: number,
  sigma: SigmaBands,
  extremos: ExtremosOutputs,
  vtc: VtcOutputs,
  b3Bridge?: B3BridgeTick
): SuperDomSnapshot {
  const center = roundToHalfTick(currentPrice || sigma.equilibrio);
  const recentCandles = candles.slice(-24);
  const avgVol20 =
    candles.slice(-21, -1).reduce((acc, c) => acc + c.volume, 0) /
    Math.max(candles.slice(-21, -1).length, 1);
  const lastVol = candles[candles.length - 1]?.volume ?? avgVol20;
  const volumeRatio20 = Number((lastVol / Math.max(avgVol20, 1)).toFixed(2));

  const keyMarkings: Array<{ price: number; label: string; tone: 'resistance' | 'support' | 'fair' }> = [
    { price: sigma.maximaExtrema15, label: '+1.5σ Extrema', tone: 'resistance' },
    { price: sigma.maximaProvavel10, label: '+1σ Provável', tone: 'resistance' },
    { price: extremos.extremo2Alta, label: 'Extremo 2 Alta', tone: 'resistance' },
    { price: extremos.extremo1Alta, label: 'Extremo 1 Alta', tone: 'resistance' },
    { price: vtc.trava0Baixa, label: 'VTC Trava0', tone: 'resistance' },
    { price: sigma.equilibrio, label: 'Equilíbrio / Justo', tone: 'fair' },
    { price: vtc.trava1Baixa, label: 'VTC Trava1', tone: 'support' },
    { price: extremos.extremo1Baixa, label: 'Extremo 1 Baixa', tone: 'support' },
    { price: extremos.extremo2Baixa, label: 'Extremo 2 Baixa', tone: 'support' },
    { price: sigma.minimaProvavel10, label: '-1σ Provável', tone: 'support' },
    { price: sigma.minimaExtrema15, label: '-1.5σ Extrema', tone: 'support' },
  ];

  // Build 15 price levels around center in 0.5pt steps (total +/- 3.5 pts) plus nearest key markings
  const priceSet = new Set<number>();
  for (let step = -7; step <= 7; step++) {
    priceSet.add(roundToHalfTick(center + step * 0.5));
  }
  const prices = Array.from(priceSet).sort((a, b) => b - a);

  const hasLiveDom =
    Boolean(b3Bridge?.domBids && b3Bridge.domBids.length > 0) ||
    Boolean(b3Bridge?.domAsks && b3Bridge.domAsks.length > 0);

  const bidMap = new Map<number, number>();
  const askMap = new Map<number, number>();
  b3Bridge?.domBids?.forEach((b) => bidMap.set(roundToHalfTick(b.price), b.qty));
  b3Bridge?.domAsks?.forEach((a) => askMap.set(roundToHalfTick(a.price), a.qty));

  let totalBidQty = 0;
  let totalAskQty = 0;

  const rows: DomLevelRow[] = prices.map((p) => {
    // Accumulate candle Volume at Price (VAP) & directional delta near this level
    let vapVolume = 0;
    let deltaVolume = 0;
    for (const c of recentCandles) {
      if (p >= c.low - 0.5 && p <= c.high + 0.5) {
        const span = Math.max(Math.round((c.high - c.low) * 2) + 1, 1);
        const share = c.volume / span;
        vapVolume += share;
        deltaVolume += c.close >= c.open ? share * 0.45 : -share * 0.45;
      }
    }

    let bidQty = 0;
    let askQty = 0;
    if (hasLiveDom) {
      bidQty = bidMap.get(p) ?? 0;
      askQty = askMap.get(p) ?? 0;
    } else {
      // Derived liquidity estimate around markings when MT5/RTD book isn't connected
      const nearestMark = keyMarkings.find((m) => Math.abs(m.price - p) <= 0.5);
      const baseBook = Math.round(65 + (vapVolume % 120));
      if (p <= center) {
        bidQty = nearestMark?.tone === 'support' ? baseBook * 3 : baseBook;
      }
      if (p >= center) {
        askQty = nearestMark?.tone === 'resistance' ? baseBook * 3 : baseBook;
      }
    }

    totalBidQty += bidQty;
    totalAskQty += askQty;

    const mark = keyMarkings.find((m) => Math.abs(m.price - p) <= 0.5);
    return {
      price: p,
      bidQty: Math.round(bidQty),
      askQty: Math.round(askQty),
      vapVolume: Math.round(vapVolume),
      deltaVolume: Math.round(deltaVolume),
      markerLabel: mark ? mark.label : null,
      markerTone: mark ? mark.tone : null,
      isLastPrice: Math.abs(p - center) < 0.26,
    };
  });

  const nearUpperMark =
    center >= sigma.maximaProvavel10 - 2.0 ||
    center >= extremos.extremo1Alta - 2.0 ||
    center >= vtc.trava0Baixa - 2.0;
  const nearLowerMark =
    center <= sigma.minimaProvavel10 + 2.0 ||
    center <= extremos.extremo1Baixa + 2.0 ||
    center <= vtc.trava1Baixa + 2.0;

  let absorptionSignal: SuperDomSnapshot['absorptionSignal'] = 'EQUILIBRADO';
  let summary =
    'Livro equilibrado. Aguarde o preço encostar em uma marcação com pico de volume (>= 1.25x).';

  if (totalAskQty > totalBidQty * 1.15 && (nearUpperMark || volumeRatio20 >= 1.25)) {
    absorptionSignal = 'ABSORCAO_VENDA';
    summary = `Defesa vendedora próxima à resistência (${totalAskQty} Ask vs ${totalBidQty} Bid · Vol ${volumeRatio20}x).`;
  } else if (totalBidQty > totalAskQty * 1.15 && (nearLowerMark || volumeRatio20 >= 1.25)) {
    absorptionSignal = 'ABSORCAO_COMPRA';
    summary = `Defesa compradora próxima ao suporte (${totalBidQty} Bid vs ${totalAskQty} Ask · Vol ${volumeRatio20}x).`;
  }

  return {
    mode: hasLiveDom ? 'LIVE_RTD' : 'ESTIMATED_VAP',
    currentPrice: center,
    totalBidQty: Math.round(totalBidQty),
    totalAskQty: Math.round(totalAskQty),
    volumeRatio20,
    absorptionSignal,
    summary,
    rows,
  };
}

function getBrtDateKey(unixSec: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(unixSec * 1000));
}

function buildFiboLevels(swingLow: number, swingHigh: number, direction: 'UP' | 'DOWN') {
  const hi = roundToHalfTick(swingHigh);
  const lo = roundToHalfTick(swingLow);
  const legPoints = Number(Math.max(hi - lo, 0).toFixed(1));
  if (direction === 'UP') {
    return {
      swingHigh: hi,
      swingLow: lo,
      legPoints,
      level0: hi,
      level20: roundToHalfTick(hi - legPoints * 0.2),
      level50: roundToHalfTick(hi - legPoints * 0.5),
      level80: roundToHalfTick(hi - legPoints * 0.8),
      level100: lo,
    };
  }
  return {
    swingHigh: hi,
    swingLow: lo,
    legPoints,
    level0: lo,
    level20: roundToHalfTick(lo + legPoints * 0.2),
    level50: roundToHalfTick(lo + legPoints * 0.5),
    level80: roundToHalfTick(lo + legPoints * 0.8),
    level100: hi,
  };
}

export function computeM1StructuralFibo(
  m1Candles: Candle5m[],
  livePrice?: number
): FiboDollarSetup {
  if (!m1Candles || m1Candles.length === 0) {
    return {
      active: false,
      anchorTimeframe: 'M1',
      direction: 'UP',
      swingHigh: 0,
      swingLow: 0,
      swingHighTime: null,
      swingLowTime: null,
      legPoints: 0,
      level0: 0,
      level20: 0,
      level50: 0,
      level80: 0,
      level100: 0,
      structureBroken: false,
      triggerZone: 'NONE',
      touchedZone: 'NONE',
      respectConfirmed: false,
      targetReached: false,
      status: 'AGUARDANDO_PERNA',
      structureEvent: 'AGUARDANDO',
      recalcCount: 0,
      statusReason: 'Aguardando candles M1 da sessão para traçar a estrutura do dia.',
    };
  }

  const sorted = [...m1Candles].sort((a, b) => a.time - b.time);
  const latestDayKey = getBrtDateKey(sorted[sorted.length - 1].time);
  const sameDay = sorted.filter((c) => getBrtDateKey(c.time) === latestDayKey);
  const sessionCandles = sameDay.length >= 2 ? sameDay : sorted;

  let dayLow = sessionCandles[0].low;
  let dayLowTime = sessionCandles[0].time;
  let dayLowIdx = 0;
  let dayHigh = sessionCandles[0].high;
  let dayHighTime = sessionCandles[0].time;
  let dayHighIdx = 0;

  let locked = false;
  let direction: 'UP' | 'DOWN' = 'UP';
  let anchorLow = dayLow;
  let anchorLowTime = dayLowTime;
  let anchorHigh = dayHigh;
  let anchorHighTime = dayHighTime;

  let touchedZone: '20%' | '80%' | 'NONE' = 'NONE';
  let respectConfirmed = false;
  let targetReached = false;
  let structureEvent: FiboStructureEvent = 'AGUARDANDO';
  let recalcCount = 0;
  let structureBroken = false;

  let reactionExtremePrice: number | null = null;
  let reactionExtremeTime: number | null = null;
  let reactionExtremeIdx = -1;
  let counterPivotHigh: { price: number; time: number; idx: number } | null = null;
  let counterPivotLow: { price: number; time: number; idx: number } | null = null;
  let lastSwingHigh: { price: number; time: number; idx: number } | null = null;
  let lastSwingLow: { price: number; time: number; idx: number } | null = null;

  let pendingReanchor: {
    direction: 'UP' | 'DOWN';
    originPrice: number;
    originTime: number;
    extremePrice: number;
    extremeTime: number;
    event: 'CHOCH' | 'BOS' | 'ALVO_ATINGIDO';
  } | null = null;

  for (let i = 0; i < sessionCandles.length; i++) {
    const c = sessionCandles[i];

    if (c.low < dayLow) {
      dayLow = c.low;
      dayLowTime = c.time;
      dayLowIdx = i;
    }
    if (c.high > dayHigh) {
      dayHigh = c.high;
      dayHighTime = c.time;
      dayHighIdx = i;
    }

    // Confirm 2-bar fractal swing pivots without lookahead (evaluating p = i - 2)
    if (i >= 4) {
      const p = i - 2;
      const mid = sessionCandles[p];
      const isSwHigh =
        mid.high >= sessionCandles[p - 1].high &&
        mid.high >= sessionCandles[p - 2].high &&
        mid.high > sessionCandles[p + 1].high &&
        mid.high > sessionCandles[p + 2].high;
      const isSwLow =
        mid.low <= sessionCandles[p - 1].low &&
        mid.low <= sessionCandles[p - 2].low &&
        mid.low < sessionCandles[p + 1].low &&
        mid.low < sessionCandles[p + 2].low;

      if (isSwHigh) {
        lastSwingHigh = { price: mid.high, time: mid.time, idx: p };
        if (locked && touchedZone !== 'NONE' && reactionExtremeIdx >= 0 && p >= reactionExtremeIdx) {
          if (!counterPivotHigh || mid.high >= counterPivotHigh.price) {
            counterPivotHigh = { price: mid.high, time: mid.time, idx: p };
          }
        }
      }
      if (isSwLow) {
        lastSwingLow = { price: mid.low, time: mid.time, idx: p };
        if (locked && touchedZone !== 'NONE' && reactionExtremeIdx >= 0 && p >= reactionExtremeIdx) {
          if (!counterPivotLow || mid.low <= counterPivotLow.price) {
            counterPivotLow = { price: mid.low, time: mid.time, idx: p };
          }
        }
      }
    }

    if (!locked) {
      if (dayHigh - dayLow >= 10.0) {
        locked = true;
        anchorLow = dayLow;
        anchorLowTime = dayLowTime;
        anchorHigh = dayHigh;
        anchorHighTime = dayHighTime;
        direction = dayHighIdx >= dayLowIdx ? 'UP' : 'DOWN';
        structureEvent = 'INICIAL_DIA';
      }
      continue;
    }

    // If a structural break invalidated the old leg and awaits 10.0 pts on the new leg
    if (pendingReanchor) {
      if (pendingReanchor.direction === 'UP' && c.high > pendingReanchor.extremePrice) {
        pendingReanchor.extremePrice = c.high;
        pendingReanchor.extremeTime = c.time;
      } else if (pendingReanchor.direction === 'DOWN' && c.low < pendingReanchor.extremePrice) {
        pendingReanchor.extremePrice = c.low;
        pendingReanchor.extremeTime = c.time;
      }

      if (Math.abs(pendingReanchor.extremePrice - pendingReanchor.originPrice) >= 10.0) {
        if (pendingReanchor.direction === 'UP') {
          anchorLow = pendingReanchor.originPrice;
          anchorLowTime = pendingReanchor.originTime;
          anchorHigh = pendingReanchor.extremePrice;
          anchorHighTime = pendingReanchor.extremeTime;
        } else {
          anchorHigh = pendingReanchor.originPrice;
          anchorHighTime = pendingReanchor.originTime;
          anchorLow = pendingReanchor.extremePrice;
          anchorLowTime = pendingReanchor.extremeTime;
        }
        direction = pendingReanchor.direction;
        structureEvent = pendingReanchor.event;
        recalcCount += 1;
        touchedZone = 'NONE';
        respectConfirmed = false;
        targetReached = false;
        structureBroken = false;
        reactionExtremePrice = null;
        reactionExtremeTime = null;
        reactionExtremeIdx = -1;
        counterPivotHigh = null;
        counterPivotLow = null;
        pendingReanchor = null;
      }
      continue;
    }

    const levels = buildFiboLevels(anchorLow, anchorHigh, direction);

    // Phase 1: Initial / newly anchored leg still expanding before pulling back into 20% or 80%
    if (touchedZone === 'NONE') {
      if (direction === 'UP' && c.high > anchorHigh) {
        anchorHigh = c.high;
        anchorHighTime = c.time;
      } else if (direction === 'DOWN' && c.low < anchorLow) {
        anchorLow = c.low;
        anchorLowTime = c.time;
      }

      const updated = buildFiboLevels(anchorLow, anchorHigh, direction);
      const tol = 0.8;

      if (direction === 'UP') {
        if (c.low <= updated.level80 + tol) {
          touchedZone = '80%';
          reactionExtremePrice = c.low;
          reactionExtremeTime = c.time;
          reactionExtremeIdx = i;
        } else if (c.low <= updated.level20 + tol) {
          touchedZone = '20%';
          reactionExtremePrice = c.low;
          reactionExtremeTime = c.time;
          reactionExtremeIdx = i;
        }
      } else {
        if (c.high >= updated.level80 - tol) {
          touchedZone = '80%';
          reactionExtremePrice = c.high;
          reactionExtremeTime = c.time;
          reactionExtremeIdx = i;
        } else if (c.high >= updated.level20 - tol) {
          touchedZone = '20%';
          reactionExtremePrice = c.high;
          reactionExtremeTime = c.time;
          reactionExtremeIdx = i;
        }
      }
      continue;
    }

    // Phase 2: Price already reached 20% or 80% -> Fibo anchors remain LOCKED until target or CHoCH/BOS >= 10 pts
    if (direction === 'UP') {
      if (!respectConfirmed && c.low <= levels.level80 + 0.8 && touchedZone === '20%') {
        touchedZone = '80%';
      }
      if (reactionExtremePrice === null || c.low < reactionExtremePrice) {
        reactionExtremePrice = c.low;
        reactionExtremeTime = c.time;
        reactionExtremeIdx = i;
      }
      const zonePrice = touchedZone === '80%' ? levels.level80 : levels.level20;
      if (!respectConfirmed && c.close > c.open && c.close >= zonePrice) {
        respectConfirmed = true;
      }

      // Check 1: BOS / Target 0% Reached (Candle closes above anchorHigh after touching 20%/80%)
      const originLow = reactionExtremePrice ?? anchorLow;
      const originLowTime = reactionExtremeTime ?? anchorLowTime;
      if (c.close > anchorHigh) {
        targetReached = true;
        structureBroken = true;
        const newSpan = c.high - originLow;
        if (newSpan >= 10.0) {
          anchorLow = originLow;
          anchorLowTime = originLowTime;
          anchorHigh = c.high;
          anchorHighTime = c.time;
          direction = 'UP';
          structureEvent = 'BOS';
          recalcCount += 1;
          touchedZone = 'NONE';
          respectConfirmed = false;
          targetReached = false;
          structureBroken = false;
          reactionExtremePrice = null;
          reactionExtremeTime = null;
          reactionExtremeIdx = -1;
          counterPivotHigh = null;
          counterPivotLow = null;
        } else {
          pendingReanchor = {
            direction: 'UP',
            originPrice: originLow,
            originTime: originLowTime,
            extremePrice: c.high,
            extremeTime: c.time,
            event: 'BOS',
          };
        }
        continue;
      }

      // Check 2: Bearish CHoCH (Candle closes below 100% origin OR last opposing swing low after bounce >= 10 pts)
      const chochDownPivot =
        counterPivotLow && c.close < counterPivotLow.price && (counterPivotHigh?.price ?? anchorHigh) - c.low >= 10.0
          ? counterPivotHigh ?? { price: anchorHigh, time: anchorHighTime }
          : c.close < anchorLow
            ? lastSwingHigh && lastSwingHigh.price - c.low >= 10.0
              ? lastSwingHigh
              : { price: anchorHigh, time: anchorHighTime }
            : null;

      if (chochDownPivot) {
        structureBroken = true;
        const newSpan = chochDownPivot.price - c.low;
        if (newSpan >= 10.0) {
          anchorHigh = chochDownPivot.price;
          anchorHighTime = chochDownPivot.time;
          anchorLow = c.low;
          anchorLowTime = c.time;
          direction = 'DOWN';
          structureEvent = 'CHOCH';
          recalcCount += 1;
          touchedZone = 'NONE';
          respectConfirmed = false;
          targetReached = false;
          structureBroken = false;
          reactionExtremePrice = null;
          reactionExtremeTime = null;
          reactionExtremeIdx = -1;
          counterPivotHigh = null;
          counterPivotLow = null;
        } else {
          pendingReanchor = {
            direction: 'DOWN',
            originPrice: chochDownPivot.price,
            originTime: chochDownPivot.time,
            extremePrice: c.low,
            extremeTime: c.time,
            event: 'CHOCH',
          };
        }
        continue;
      }

      // Check 3: Respect at 20%/80% + Bullish CHoCH inside pullback with >= 10 pts reversal leg
      if (
        respectConfirmed &&
        counterPivotHigh &&
        counterPivotHigh.idx > reactionExtremeIdx &&
        c.close > counterPivotHigh.price &&
        c.high - originLow >= 10.0
      ) {
        anchorLow = originLow;
        anchorLowTime = originLowTime;
        anchorHigh = c.high;
        anchorHighTime = c.time;
        direction = 'UP';
        structureEvent = 'CHOCH';
        recalcCount += 1;
        touchedZone = 'NONE';
        respectConfirmed = false;
        targetReached = false;
        structureBroken = false;
        reactionExtremePrice = null;
        reactionExtremeTime = null;
        reactionExtremeIdx = -1;
        counterPivotHigh = null;
        counterPivotLow = null;
      }
    } else {
      if (!respectConfirmed && c.high >= levels.level80 - 0.8 && touchedZone === '20%') {
        touchedZone = '80%';
      }
      if (reactionExtremePrice === null || c.high > reactionExtremePrice) {
        reactionExtremePrice = c.high;
        reactionExtremeTime = c.time;
        reactionExtremeIdx = i;
      }
      const zonePrice = touchedZone === '80%' ? levels.level80 : levels.level20;
      if (!respectConfirmed && c.close < c.open && c.close <= zonePrice) {
        respectConfirmed = true;
      }

      // Check 1: BOS / Target 0% Reached (Candle closes below anchorLow after touching 20%/80%)
      const originHigh = reactionExtremePrice ?? anchorHigh;
      const originHighTime = reactionExtremeTime ?? anchorHighTime;
      if (c.close < anchorLow) {
        targetReached = true;
        structureBroken = true;
        const newSpan = originHigh - c.low;
        if (newSpan >= 10.0) {
          anchorHigh = originHigh;
          anchorHighTime = originHighTime;
          anchorLow = c.low;
          anchorLowTime = c.time;
          direction = 'DOWN';
          structureEvent = 'BOS';
          recalcCount += 1;
          touchedZone = 'NONE';
          respectConfirmed = false;
          targetReached = false;
          structureBroken = false;
          reactionExtremePrice = null;
          reactionExtremeTime = null;
          reactionExtremeIdx = -1;
          counterPivotHigh = null;
          counterPivotLow = null;
        } else {
          pendingReanchor = {
            direction: 'DOWN',
            originPrice: originHigh,
            originTime: originHighTime,
            extremePrice: c.low,
            extremeTime: c.time,
            event: 'BOS',
          };
        }
        continue;
      }

      // Check 2: Bullish CHoCH (Candle closes above 100% origin OR opposing swing high with >= 10 pts)
      const chochUpPivot =
        counterPivotHigh && c.close > counterPivotHigh.price && c.high - (counterPivotLow?.price ?? anchorLow) >= 10.0
          ? counterPivotLow ?? { price: anchorLow, time: anchorLowTime }
          : c.close > anchorHigh
            ? lastSwingLow && c.high - lastSwingLow.price >= 10.0
              ? lastSwingLow
              : { price: anchorLow, time: anchorLowTime }
            : null;

      if (chochUpPivot) {
        structureBroken = true;
        const newSpan = c.high - chochUpPivot.price;
        if (newSpan >= 10.0) {
          anchorLow = chochUpPivot.price;
          anchorLowTime = chochUpPivot.time;
          anchorHigh = c.high;
          anchorHighTime = c.time;
          direction = 'UP';
          structureEvent = 'CHOCH';
          recalcCount += 1;
          touchedZone = 'NONE';
          respectConfirmed = false;
          targetReached = false;
          structureBroken = false;
          reactionExtremePrice = null;
          reactionExtremeTime = null;
          reactionExtremeIdx = -1;
          counterPivotHigh = null;
          counterPivotLow = null;
        } else {
          pendingReanchor = {
            direction: 'UP',
            originPrice: chochUpPivot.price,
            originTime: chochUpPivot.time,
            extremePrice: c.high,
            extremeTime: c.time,
            event: 'CHOCH',
          };
        }
        continue;
      }

      // Check 3: Respect at 20%/80% + Bearish CHoCH inside pullback with >= 10 pts reversal leg
      if (
        respectConfirmed &&
        counterPivotLow &&
        counterPivotLow.idx > reactionExtremeIdx &&
        c.close < counterPivotLow.price &&
        originHigh - c.low >= 10.0
      ) {
        anchorHigh = originHigh;
        anchorHighTime = originHighTime;
        anchorLow = c.low;
        anchorLowTime = c.time;
        direction = 'DOWN';
        structureEvent = 'CHOCH';
        recalcCount += 1;
        touchedZone = 'NONE';
        respectConfirmed = false;
        targetReached = false;
        structureBroken = false;
        reactionExtremePrice = null;
        reactionExtremeTime = null;
        reactionExtremeIdx = -1;
        counterPivotHigh = null;
        counterPivotLow = null;
      }
    }
  }

  const finalLevels = buildFiboLevels(
    locked ? anchorLow : dayLow,
    locked ? anchorHigh : dayHigh,
    direction
  );
  const evalPrice = livePrice ?? sessionCandles[sessionCandles.length - 1].close;
  const near20 = locked && Math.abs(evalPrice - finalLevels.level20) <= 2.5;
  const near80 = locked && Math.abs(evalPrice - finalLevels.level80) <= 2.5;
  const triggerZone: '20%' | '80%' | 'NONE' = near80 ? '80%' : near20 ? '20%' : 'NONE';

  let status: FiboLifecycleStatus = 'TRAVADA_ESTRUTURA';
  let statusReason = `Fibo M1 travada na estrutura do dia (${finalLevels.legPoints.toFixed(1)} pts). Aguardando toque em 20% ou 80%.`;

  if (!locked) {
    status = 'AGUARDANDO_PERNA';
    statusReason = `Aguardando perna inicial do dia no M1 atingir 10.0 pts (atual: ${finalLevels.legPoints.toFixed(1)} pts).`;
  } else if (triggerZone === '80%') {
    status = 'EM_ZONA_80';
    statusReason = `Preço na zona institucional de 80% (${finalLevels.level80.toFixed(1)} pts) no M1 — região válida para gatilho.`;
  } else if (triggerZone === '20%') {
    status = 'EM_ZONA_20';
    statusReason = `Preço na zona de continuidade de 20% (${finalLevels.level20.toFixed(1)} pts) no M1 — região válida para gatilho.`;
  } else if (respectConfirmed) {
    status = 'RESPEITOU_AGUARDANDO_ROMPIMENTO';
    statusReason = `Região ${touchedZone} respeitada no M1. Fibo permanece travada até atingir alvo (0%) ou novo CHoCH/BOS (≥10 pts).`;
  } else if (recalcCount > 0) {
    status = 'RECALCULADA_CHOCH_BOS';
    statusReason = `Recalculada automaticamente (#${recalcCount}) após ${structureEvent} no M1 com nova perna de ${finalLevels.legPoints.toFixed(1)} pts.`;
  }

  return {
    active: locked,
    anchorTimeframe: 'M1',
    direction,
    swingHigh: finalLevels.swingHigh,
    swingLow: finalLevels.swingLow,
    swingHighTime: anchorHighTime,
    swingLowTime: anchorLowTime,
    legPoints: finalLevels.legPoints,
    level0: finalLevels.level0,
    level20: finalLevels.level20,
    level50: finalLevels.level50,
    level80: finalLevels.level80,
    level100: finalLevels.level100,
    structureBroken,
    triggerZone,
    touchedZone,
    respectConfirmed,
    targetReached,
    status,
    structureEvent,
    recalcCount,
    statusReason,
  };
}

export function computeTechnicalAnalysis(
  candles: Candle5m[],
  sigma: SigmaBands,
  extremos: ExtremosOutputs,
  vtc: VtcOutputs,
  lockout: LockoutStatus,
  b3Bridge?: B3BridgeTick,
  m1Candles?: Candle5m[]
): TechnicalAnalysis {
  const fiboSourceCandles = m1Candles && m1Candles.length > 0 ? m1Candles : candles;

  if (candles.length === 0) {
    const emptyDom = computeSuperDomSnapshot([], sigma.equilibrio, sigma, extremos, vtc, b3Bridge);
    return {
      bollingerUpper: [],
      bollingerMid: [],
      bollingerLower: [],
      mm9: [],
      mm81: [],
      macd: [],
      stochastic: [],
      vwapDaily: [],
      vwapD1: sigma.equilibrio,
      vwapD2: sigma.equilibrio,
      anchoredVwaps: [],
      fibo: computeM1StructuralFibo(fiboSourceCandles, b3Bridge?.wdoLast ?? undefined),
      reversal: {
        active: false,
        blockedByCalendar: lockout.active,
        type: 'AGUARDANDO',
        reasons: [],
        price: null,
        time: null,
        bandHit: null,
        bollingerBreach: false,
        macdMomentumLoss: false,
        stochDivergence: false,
        fiboConfluence: false,
        volumeConfirmed: false,
        volumeRatio: 1,
        entryPlan: {
          action: 'AGUARDAR',
          entryPrice: null,
          stopRef: null,
          targetRef: null,
          summary: 'Aguardando candles para avaliar entrada nas marcações.',
        },
      },
      triggerCandles: [],
      superDom: emptyDom,
      reversalMarkers: [],
    };
  }

  const closes = candles.map((c) => c.close);

  // Bollinger (20, 2)
  const bollingerUpper: TimeValuePoint[] = [];
  const bollingerMid: TimeValuePoint[] = [];
  const bollingerLower: TimeValuePoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    if (i < 19) continue;
    const window = closes.slice(i - 19, i + 1);
    const mean = window.reduce((a, b) => a + b, 0) / 20;
    const std = Math.sqrt(window.reduce((acc, v) => acc + (v - mean) ** 2, 0) / 20);
    bollingerMid.push({ time: candles[i].time, value: Number(mean.toFixed(2)) });
    bollingerUpper.push({ time: candles[i].time, value: Number((mean + 2 * std).toFixed(2)) });
    bollingerLower.push({ time: candles[i].time, value: Number((mean - 2 * std).toFixed(2)) });
  }

  // MM 9 & MM 81 (from mentoring chart setup)
  const sma9 = calcSMA(closes, 9);
  const sma81 = calcSMA(closes, Math.min(81, Math.max(20, Math.floor(closes.length * 0.6))));
  const mm9: TimeValuePoint[] = [];
  const mm81: TimeValuePoint[] = [];

  candles.forEach((c, idx) => {
    if (sma9[idx] !== null) mm9.push({ time: c.time, value: Number((sma9[idx] as number).toFixed(2)) });
    if (sma81[idx] !== null) mm81.push({ time: c.time, value: Number((sma81[idx] as number).toFixed(2)) });
  });

  // MACD (12, 26, 9)
  const ema12 = calcEMA(closes, 12);
  const ema26 = calcEMA(closes, 26);
  const macdLine = closes.map((_, i) => ema12[i] - ema26[i]);
  const signalLine = calcEMA(macdLine, 9);
  const macd: MacdPoint[] = candles.map((c, i) => ({
    time: c.time,
    macd: Number(macdLine[i].toFixed(3)),
    signal: Number(signalLine[i].toFixed(3)),
    histogram: Number((macdLine[i] - signalLine[i]).toFixed(3)),
  }));

  // Estocástico Pleno (14, 3) + MM 3
  const rawK: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const start = Math.max(0, i - 13);
    const slice = candles.slice(start, i + 1);
    const highest = Math.max(...slice.map((s) => s.high));
    const lowest = Math.min(...slice.map((s) => s.low));
    const k = highest === lowest ? 50 : ((candles[i].close - lowest) / (highest - lowest)) * 100;
    rawK.push(k);
  }
  const smoothedK = calcSMA(rawK, 3).map((v, i) => (v === null ? rawK[i] : v));
  const smoothedD = calcSMA(smoothedK, 3).map((v, i) => (v === null ? smoothedK[i] : v));
  const stochastic: StochPoint[] = candles.map((c, i) => ({
    time: c.time,
    k: Number(smoothedK[i].toFixed(2)),
    d: Number(smoothedD[i].toFixed(2)),
  }));

  // VWAP Diária + D-1 / D-2 + Ancoradas nos horários de PTAX (10h, 11h, 12h, 13h) e Ajuste (16h)
  const vwapDaily: TimeValuePoint[] = [];
  let cumPV = 0;
  let cumV = 0;
  const sessionStartIdx = Math.max(0, candles.length - 72); // ~last 6h of 5m candles

  for (let i = 0; i < candles.length; i++) {
    if (i === sessionStartIdx) {
      cumPV = 0;
      cumV = 0;
    }
    const typical = (candles[i].high + candles[i].low + candles[i].close) / 3;
    const vol = Math.max(candles[i].volume, 1);
    cumPV += typical * vol;
    cumV += vol;
    vwapDaily.push({
      time: candles[i].time,
      value: Number((cumPV / cumV).toFixed(2)),
    });
  }

  const prevSlice = candles.slice(0, Math.max(12, sessionStartIdx));
  const vwapD1 = roundToHalfTick(
    prevSlice.reduce((acc, c) => acc + (c.high + c.low + c.close) / 3, 0) / prevSlice.length
  );
  const vwapD2 = roundToHalfTick((vwapD1 + extremos.extremo1Alta + extremos.extremo1Baixa) / 3);

  const anchorIndices = [
    { label: 'VWAP PTAX 10:00', hourBrt: '10:00', offset: 0.2 },
    { label: 'VWAP PTAX 11:00', hourBrt: '11:00', offset: 0.4 },
    { label: 'VWAP PTAX 12:00', hourBrt: '12:00', offset: 0.6 },
    { label: 'VWAP PTAX 13:00', hourBrt: '13:00', offset: 0.78 },
    { label: 'VWAP Ajuste 16:00', hourBrt: '16:00', offset: 0.9 },
  ];

  const anchoredVwaps = anchorIndices.map((a) => {
    const start = Math.min(
      candles.length - 2,
      Math.max(0, Math.floor(sessionStartIdx + (candles.length - sessionStartIdx) * a.offset))
    );
    let pv = 0;
    let v = 0;
    for (let j = start; j < candles.length; j++) {
      const tp = (candles[j].high + candles[j].low + candles[j].close) / 3;
      const vol = Math.max(candles[j].volume, 1);
      pv += tp * vol;
      v += vol;
    }
    return {
      label: a.label,
      hourBrt: a.hourBrt,
      price: roundToHalfTick(pv / Math.max(v, 1)),
    };
  });

  const lastCandle = candles[candles.length - 1];
  const currentPrice = b3Bridge?.wdoLast ?? lastCandle.close;

  // Custom Fibonacci do Dólar (0% - 20% - 50% - 80% - 100%, always anchored on M1 structures >= 10 pts)
  const fibo: FiboDollarSetup = computeM1StructuralFibo(fiboSourceCandles, currentPrice);
  const superDom = computeSuperDomSnapshot(candles, currentPrice, sigma, extremos, vtc, b3Bridge);
  const vwapLast = vwapDaily[vwapDaily.length - 1]?.value ?? sigma.equilibrio;

  // Evaluate Reversal Markers, Colored Trigger Candles & Active Trigger
  const reversalMarkers: TechnicalAnalysis['reversalMarkers'] = [];
  const triggerCandles: TriggerCandleMarker[] = [];
  const bbMap = new Map<number, { upper: number; lower: number }>();
  bollingerUpper.forEach((b, idx) => {
    bbMap.set(b.time, { upper: b.value, lower: bollingerLower[idx].value });
  });

  let latestReversal: ReversalTriggerState = {
    active: false,
    blockedByCalendar: lockout.active,
    type: 'AGUARDANDO',
    reasons: [],
    price: null,
    time: null,
    bandHit: null,
    bollingerBreach: false,
    macdMomentumLoss: false,
    stochDivergence: false,
    fiboConfluence: false,
    volumeConfirmed: superDom.volumeRatio20 >= 1.15,
    volumeRatio: superDom.volumeRatio20,
    entryPlan: {
      action: 'AGUARDAR',
      entryPrice: null,
      stopRef: null,
      targetRef: roundToHalfTick((vwapLast + sigma.equilibrio) / 2),
      summary: 'Preço no meio do caminho. Aguarde tocar uma marcação (verde ou vermelha) com aumento de volume.',
    },
  };

  const touchesLevel = (bar: Candle5m, level: number, tol = 2.0): boolean =>
    Number.isFinite(level) && level > 0 && bar.high >= level - tol && bar.low <= level + tol;

  for (let i = Math.max(26, candles.length - 36); i < candles.length; i++) {
    const c = candles[i];
    const bb = bbMap.get(c.time);
    const macdCurr = macd[i];
    const macdPrev = macd[i - 1];
    const stochCurr = stochastic[i];
    const stochPrev = stochastic[i - 1];

    if (!bb || !macdCurr || !macdPrev || !stochCurr || !stochPrev) continue;

    const avgVolWindow = candles.slice(Math.max(0, i - 20), i);
    const avgVol =
      avgVolWindow.reduce((acc, item) => acc + item.volume, 0) / Math.max(avgVolWindow.length, 1);
    const barVolRatio = Number((c.volume / Math.max(avgVol, 1)).toFixed(2));
    const volOk = barVolRatio >= 1.15;

    const isLast = i === candles.length - 1;

    // Mandatory restriction: Triggers ONLY allowed directly at valid Markings (±1σ/±1.5σ, Extremos WDO, Travas VTC, Fibo M1 20%/80%)
    const resMarkings: Array<{ label: string; price: number }> = [
      { label: 'Máxima Extrema (+1.5σ)', price: sigma.maximaExtrema15 },
      { label: 'Máxima Provável (+1σ)', price: sigma.maximaProvavel10 },
      { label: 'Extremo 3 Alta', price: extremos.extremo3Alta },
      { label: 'Extremo 2 Alta', price: extremos.extremo2Alta },
      { label: 'Extremo 1 (Máx D-1)', price: extremos.extremo1Alta },
      { label: 'Trava0 Alta (VTC)', price: vtc.trava0Alta },
      { label: 'Trava0 Baixa (VTC)', price: vtc.trava0Baixa },
    ];
    const supMarkings: Array<{ label: string; price: number }> = [
      { label: 'Mínima Extrema (-1.5σ)', price: sigma.minimaExtrema15 },
      { label: 'Mínima Provável (-1σ)', price: sigma.minimaProvavel10 },
      { label: 'Extremo 3 Baixa', price: extremos.extremo3Baixa },
      { label: 'Extremo 2 Baixa', price: extremos.extremo2Baixa },
      { label: 'Extremo 1 (Mín D-1)', price: extremos.extremo1Baixa },
      { label: 'Trava1 Alta (VTC)', price: vtc.trava1Alta },
      { label: 'Trava1 Baixa (VTC)', price: vtc.trava1Baixa },
    ];

    if (fibo.active) {
      if (fibo.direction === 'DOWN') {
        resMarkings.push(
          { label: 'Fibo M1 20%', price: fibo.level20 },
          { label: 'Fibo M1 80%', price: fibo.level80 }
        );
      } else {
        supMarkings.push(
          { label: 'Fibo M1 20%', price: fibo.level20 },
          { label: 'Fibo M1 80%', price: fibo.level80 }
        );
      }
    }

    const matchedRes = resMarkings.find((m) => touchesLevel(c, m.price, 2.0)) ?? null;
    const matchedSup = supMarkings.find((m) => touchesLevel(c, m.price, 2.0)) ?? null;
    const hitUpperBand = matchedRes !== null;
    const hitLowerBand = matchedSup !== null;

    const bbUpperBreach = c.high >= bb.upper;
    const bbLowerBreach = c.low <= bb.lower;

    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const body = Math.max(Math.abs(c.close - c.open), 0.5);

    const macdTopLoss = macdCurr.histogram > 0 && macdCurr.histogram < macdPrev.histogram;
    const macdBottomLoss = macdCurr.histogram < 0 && macdCurr.histogram > macdPrev.histogram;

    const stochOverboughtTurn =
      (stochCurr.k > 72 && stochCurr.k < stochPrev.k) ||
      (stochCurr.k > 70 && c.close < c.open && upperWick >= body * 0.8);
    const stochOversoldTurn =
      (stochCurr.k < 28 && stochCurr.k > stochPrev.k) ||
      (stochCurr.k < 30 && c.close > c.open && lowerWick >= body * 0.8);

    const topConfluence =
      hitUpperBand &&
      (bbUpperBreach || upperWick >= body * 0.7) &&
      (macdTopLoss || stochOverboughtTurn) &&
      (volOk || superDom.absorptionSignal === 'ABSORCAO_VENDA');

    const bottomConfluence =
      hitLowerBand &&
      (bbLowerBreach || lowerWick >= body * 0.7) &&
      (macdBottomLoss || stochOversoldTurn) &&
      (volOk || superDom.absorptionSignal === 'ABSORCAO_COMPRA');

    if (topConfluence && matchedRes) {
      if (!lockout.active) {
        triggerCandles.push({ time: c.time, side: 'VENDA' });
        reversalMarkers.push({
          time: c.time,
          position: 'aboveBar',
          color: '#EC4899',
          shape: 'arrowDown',
          text: 'VENDA',
        });
      }
      if (isLast) {
        const bandLabel = matchedRes.label;
        const stopRef = roundToHalfTick(Math.max(c.high, matchedRes.price) + 4.5);
        const targetRef = roundToHalfTick((vwapLast + sigma.equilibrio) / 2);
        latestReversal = {
          active: !lockout.active,
          blockedByCalendar: lockout.active,
          type: 'REVERSAO_TOPO',
          reasons: [
            `Rejeição em ${bandLabel} (${matchedRes.price.toFixed(1)})`,
            `Volume ${barVolRatio}x da média + SuperDOM`,
            bbUpperBreach ? 'Rompimento Bollinger Superior (20,2)' : 'Pavio de rejeição na resistência',
            macdTopLoss ? 'MACD perdendo força compradora' : 'Estocástico (14,3) virando em sobrecompra',
          ],
          price: c.close,
          time: c.time,
          bandHit: bandLabel,
          bollingerBreach: bbUpperBreach,
          macdMomentumLoss: macdTopLoss,
          stochDivergence: stochOverboughtTurn,
          fiboConfluence: fibo.triggerZone !== 'NONE' || bandLabel.startsWith('Fibo M1'),
          volumeConfirmed: volOk,
          volumeRatio: barVolRatio,
          entryPlan: {
            action: lockout.active ? 'AGUARDAR' : 'VENDA',
            entryPrice: c.close,
            stopRef,
            targetRef,
            summary: lockout.active
              ? 'Bloqueado por notícia ±15m.'
              : `Venda em ${bandLabel} (${c.close.toFixed(1)}) · Alvo ${targetRef.toFixed(1)} · Stop ${stopRef.toFixed(1)}.`,
          },
        };
      }
    } else if (bottomConfluence && matchedSup) {
      if (!lockout.active) {
        triggerCandles.push({ time: c.time, side: 'COMPRA' });
        reversalMarkers.push({
          time: c.time,
          position: 'belowBar',
          color: '#06B6D4',
          shape: 'arrowUp',
          text: 'COMPRA',
        });
      }
      if (isLast) {
        const bandLabel = matchedSup.label;
        const stopRef = roundToHalfTick(Math.min(c.low, matchedSup.price) - 4.5);
        const targetRef = roundToHalfTick((vwapLast + sigma.equilibrio) / 2);
        latestReversal = {
          active: !lockout.active,
          blockedByCalendar: lockout.active,
          type: 'REVERSAO_FUNDO',
          reasons: [
            `Defesa em ${bandLabel} (${matchedSup.price.toFixed(1)})`,
            `Volume ${barVolRatio}x da média + SuperDOM`,
            bbLowerBreach ? 'Rompimento Bollinger Inferior (20,2)' : 'Pavio de absorção no suporte',
            macdBottomLoss ? 'MACD perdendo força vendedora' : 'Estocástico (14,3) virando em sobrevenda',
          ],
          price: c.close,
          time: c.time,
          bandHit: bandLabel,
          bollingerBreach: bbLowerBreach,
          macdMomentumLoss: macdBottomLoss,
          stochDivergence: stochOversoldTurn,
          fiboConfluence: fibo.triggerZone !== 'NONE' || bandLabel.startsWith('Fibo M1'),
          volumeConfirmed: volOk,
          volumeRatio: barVolRatio,
          entryPlan: {
            action: lockout.active ? 'AGUARDAR' : 'COMPRA',
            entryPrice: c.close,
            stopRef,
            targetRef,
            summary: lockout.active
              ? 'Bloqueado por notícia ±15m.'
              : `Compra em ${bandLabel} (${c.close.toFixed(1)}) · Alvo ${targetRef.toFixed(1)} · Stop ${stopRef.toFixed(1)}.`,
          },
        };
      }
    } else if (isLast) {
      const reasons: string[] = [];
      if (hitUpperBand || hitLowerBand) reasons.push('Preço encostando em marcação importante');
      if (fibo.triggerZone !== 'NONE') reasons.push(`Confluência em Fibo M1 ${fibo.triggerZone}`);
      if (volOk) reasons.push(`Volume elevado (${barVolRatio}x) monitorado`);
      if (bbUpperBreach || bbLowerBreach) reasons.push('Rompimento de Bollinger (20,2) ativo');
      if (macdTopLoss || macdBottomLoss) reasons.push('Histograma MACD perdendo inclinação');
      if (stochOverboughtTurn || stochOversoldTurn) reasons.push('Estocástico (14,3) em zona extrema');

      latestReversal = {
        active: false,
        blockedByCalendar: lockout.active,
        type: 'AGUARDANDO',
        reasons:
          reasons.length > 0
            ? reasons
            : ['Aguardando o preço chegar a uma marcação (±1σ, ±1.5σ ou Extremo) com volume e rejeição'],
        price: c.close,
        time: c.time,
        bandHit: hitUpperBand ? 'Próximo de Resistência' : hitLowerBand ? 'Próximo de Suporte' : null,
        bollingerBreach: bbUpperBreach || bbLowerBreach,
        macdMomentumLoss: macdTopLoss || macdBottomLoss,
        stochDivergence: stochOverboughtTurn || stochOversoldTurn,
        fiboConfluence: fibo.triggerZone !== 'NONE',
        volumeConfirmed: volOk,
        volumeRatio: barVolRatio,
        entryPlan: {
          action: 'AGUARDAR',
          entryPrice: null,
          stopRef: null,
          targetRef: roundToHalfTick((vwapLast + sigma.equilibrio) / 2),
          summary: hitUpperBand
            ? 'Preço perto de resistência! Observe absorção vendedora no SuperDOM antes de vender.'
            : hitLowerBand
              ? 'Preço perto de suporte! Observe absorção compradora no SuperDOM antes de comprar.'
              : 'Preço no meio do caminho. Não opere sem tocar uma marcação importante.',
        },
      };
    }
  }

  return {
    bollingerUpper,
    bollingerMid,
    bollingerLower,
    mm9,
    mm81,
    macd,
    stochastic,
    vwapDaily,
    vwapD1,
    vwapD2,
    anchoredVwaps,
    fibo,
    reversal: latestReversal,
    triggerCandles,
    superDom,
    reversalMarkers,
  };
}

export function computeMacroDiagnostic(
  quotes: MacroQuote[],
  currentWdoPrice: number,
  equilibrio: number
): MacroDiagnostic {
  const getPct = (sym: string) => quotes.find((q) => q.symbol === sym)?.changePct ?? 0;

  // Priority signals from mentoring video: Europa + USD/MXN
  const stoxx = getPct('^STOXX50E');
  const dax = getPct('^GDAXI');
  const europaDeltaPct = Number(((stoxx + dax) / 2).toFixed(2));
  const usdMxnDeltaPct = Number(getPct('MXN=X').toFixed(2));

  const dxyDeltaPct = Number(getPct('DX-Y.NYB').toFixed(2));
  const us10yDeltaPct = Number(getPct('^TNX').toFixed(2));
  const vixDeltaPct = Number(getPct('^VIX').toFixed(2));
  const goldDelta = getPct('GC=F');
  const brentDelta = getPct('BZ=F');
  const soyDelta = getPct('ZS=F');
  const commoditiesDeltaPct = Number(((brentDelta + soyDelta) / 2).toFixed(2));

  // Score (-100 to +100) driven EXCLUSIVELY by Europa (inverse) + USD/MXN (direct)
  const mxnContribution = Math.max(-50, Math.min(50, usdMxnDeltaPct * 48)); // USD/MXN up -> WDO up
  const europaContribution = Math.max(-50, Math.min(50, -europaDeltaPct * 35)); // Europa up -> WDO down
  const finalScore = Math.round(Math.max(-100, Math.min(100, mxnContribution + europaContribution)));

  const alertas: MacroDiagnostic['alertas'] = [];

  // Primary rule (determines score & directional bias): Europa & USD/MXN alignment
  if (usdMxnDeltaPct > 0.2 && europaDeltaPct < -0.2) {
    alertas.push({
      id: 'eu-mxn-bull',
      severity: 'ALTA',
      titulo: 'Confluência Europa + USD/MXN pró-Dólar',
      descricao: `USD/MXN sobe +${usdMxnDeltaPct}% enquanto Europa recua ${europaDeltaPct}%. Fluxo externo pressiona WDO para cima.`,
    });
  } else if (usdMxnDeltaPct < -0.2 && europaDeltaPct > 0.2) {
    alertas.push({
      id: 'eu-mxn-bear',
      severity: 'INFO',
      titulo: 'Confluência Europa + USD/MXN pró-Real',
      descricao: `Europa avança +${europaDeltaPct}% e USD/MXN cai ${usdMxnDeltaPct}%. Apetite a risco externo favorece queda no WDO.`,
    });
  } else if (Math.sign(usdMxnDeltaPct) === Math.sign(europaDeltaPct) && Math.abs(usdMxnDeltaPct) > 0.15 && Math.abs(europaDeltaPct) > 0.15) {
    alertas.push({
      id: 'eu-mxn-div',
      severity: 'ATENCAO',
      titulo: 'Divergência entre Europa e USD/MXN',
      descricao: `Europa (${europaDeltaPct > 0 ? '+' : ''}${europaDeltaPct}%) e Peso Mexicano (${usdMxnDeltaPct > 0 ? '+' : ''}${usdMxnDeltaPct}%) apontam direções opostas para o WDO; evite antecipar rompimentos.`,
    });
  }

  // Secondary alerts: strictly informative only (zero influence on score or bias)
  if (us10yDeltaPct > 0.5 && goldDelta > 0.25) {
    alertas.push({
      id: 'ust-gold-div',
      severity: 'ALTA',
      titulo: 'Divergência Juros EUA x Ouro (Informativo)',
      descricao:
        'Alta nominal de juros nos EUA (risco/inflação) com Ouro em alta simultânea; leitura informativa, sem influência no score.',
    });
  }

  if (dxyDeltaPct > 0.15 && brentDelta > 0.5 && soyDelta > 0.4 && vixDeltaPct < -1.0) {
    alertas.push({
      id: 'comm-vs-dxy',
      severity: 'ATENCAO',
      titulo: 'Fluxo Comercial vs. Externo (Informativo)',
      descricao:
        'DXY pressiona, mas commodities (Soja e Brent) e queda do VIX sustentam o Real; leitura informativa, sem influência no score.',
    });
  }

  let vies: MacroDiagnostic['vies'] = 'LATERAL / CUIDADO COM DIVERGÊNCIA';
  const hasEuMxnDivergence = alertas.some((a) => a.id === 'eu-mxn-div');
  if (finalScore >= 20 && !hasEuMxnDivergence) {
    vies = 'VIÉS DE ALTA';
  } else if (finalScore <= -20 && !hasEuMxnDivergence) {
    vies = 'VIÉS DE BAIXA';
  } else if (Math.abs(finalScore) >= 42) {
    vies = finalScore > 0 ? 'VIÉS DE ALTA' : 'VIÉS DE BAIXA';
  }

  const panoramaResumo = `Panorama BRT (Score 100% Europa + USD/MXN): USD/MXN (${usdMxnDeltaPct >= 0 ? '+' : ''}${usdMxnDeltaPct}%) e Bolsas Europeias (${europaDeltaPct >= 0 ? '+' : ''}${europaDeltaPct}%) definem o score direcional. Demais ativos (DXY ${dxyDeltaPct >= 0 ? '+' : ''}${dxyDeltaPct}%, Treasury 10Y ${us10yDeltaPct >= 0 ? '+' : ''}${us10yDeltaPct}%, Commodities ${commoditiesDeltaPct >= 0 ? '+' : ''}${commoditiesDeltaPct}%) seguem apenas informativos.`;

  return {
    score: finalScore,
    vies,
    panoramaResumo,
    alertas,
    europaDeltaPct,
    usdMxnDeltaPct,
    dxyDeltaPct,
    us10yDeltaPct,
    vixDeltaPct,
    commoditiesDeltaPct,
  };
}

export function computeLockoutStatus(
  calendar: EconomicEvent[],
  brtMinutesOfDay: number,
  testOverride: boolean
): LockoutStatus {
  if (testOverride) {
    return {
      active: true,
      eventTitle: 'Simulação Payroll / FOMC (Teste ±15m)',
      eventTimeBrt: 'AGORA',
      minutesDelta: 0,
      reason: 'Modo de teste ativado: reversões automáticas bloqueadas por janela de alto impacto (±15 min).',
    };
  }

  for (const ev of calendar) {
    if (ev.impact !== 'ALTO' && !ev.isLockoutTrigger) continue;
    const [hh, mm] = ev.timeBrt.split(':').map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) continue;
    const eventMin = hh * 60 + mm;
    const diff = eventMin - brtMinutesOfDay;
    if (Math.abs(diff) <= 15) {
      return {
        active: true,
        eventTitle: `${ev.country} · ${ev.title}`,
        eventTimeBrt: ev.timeBrt,
        minutesDelta: diff,
        reason: `Janela crítica (±15 min) em torno de ${ev.title} (${ev.timeBrt} BRT). Reversões contra-tendência suspensas.`,
      };
    }
  }

  return {
    active: false,
    eventTitle: null,
    eventTimeBrt: null,
    minutesDelta: null,
    reason: null,
  };
}

export function buildLevelsLadder(
  sigma: SigmaBands,
  paridade: ParidadeOutputs,
  extremos: ExtremosOutputs,
  vtc: VtcOutputs,
  diWeighted: DiWeightedOutputs,
  b3Bridge: B3BridgeTick,
  vwapDailyLast: number
): PriceLevelItem[] {
  const items: PriceLevelItem[] = [
    {
      id: 'ext3-high',
      label: 'Extremo 3 Alta (Exaustão)',
      group: 'EXTREMO',
      price: extremos.extremo3Alta,
      tone: 'resistance',
      description: 'Extensão máxima +3.5 pts sobre Extremo 2',
    },
    {
      id: 'ext2-high',
      label: 'Extremo 2 Alta (Institucional)',
      group: 'EXTREMO',
      price: extremos.extremo2Alta,
      tone: 'resistance',
      description: 'Projeção de exaustão baseada na amplitude D-1',
    },
    {
      id: 'sigma-15-high',
      label: 'Máxima Extrema (+1.5σ)',
      group: 'STAT',
      price: sigma.maximaExtrema15,
      tone: 'resistance',
      description: 'Zona estatística de exaustão compradora (20d log σ)',
    },
    {
      id: 'vtc-0-high',
      label: 'Trava0 Alta (Barreira VTC)',
      group: 'VTC',
      price: vtc.trava0Alta,
      tone: 'resistance',
      description: 'Barreira vendedora estrangeira · delta alta vol',
    },
    {
      id: 'vtc-0-low',
      label: 'Trava0 Baixa (Barreira VTC)',
      group: 'VTC',
      price: vtc.trava0Baixa,
      tone: 'resistance',
      description: 'Início da defesa vendedora VTC',
    },
    {
      id: 'sigma-10-high',
      label: 'Máxima Provável (+1σ)',
      group: 'STAT',
      price: sigma.maximaProvavel10,
      tone: 'resistance',
      description: '1ª resistência estatística diária',
    },
    {
      id: 'ext1-high',
      label: 'Extremo 1 Alta (Máx D-1)',
      group: 'EXTREMO',
      price: extremos.extremo1Alta,
      tone: 'resistance',
      description: 'Máxima oficial da sessão anterior',
    },
    {
      id: 'paridade-max',
      label: 'Máxima Paridade PTAX',
      group: 'PARIDADE',
      price: paridade.maximaParidade,
      tone: 'resistance',
      description: 'Teto da paridade com Delta aplicado',
    },
    {
      id: 'frp0-fair',
      label: 'Preço Justo B3 (Casado FRP0)',
      group: 'PARIDADE',
      price: paridade.precoJustoFrp0,
      tone: 'fair',
      description: 'Dólar Spot + pontos FRP0 08h30',
    },
    {
      id: 'paridade-justo',
      label: 'Preço Justo Paridade PTAX',
      group: 'PARIDADE',
      price: paridade.precoJustoParidade,
      tone: 'fair',
      description: paridade.diaRolagem ? 'Inativo em Dia de Rolagem' : 'Spot + Taxa Over + DXY 08h55',
    },
    {
      id: 'di-weighted',
      label: 'Preço Ponderado Curva DI',
      group: 'DI',
      price: diWeighted.precoPonderadoDi,
      tone: 'accent',
      description: diWeighted.janelaValidaAte12h ? 'Válido até 12:00 BRT' : 'Referência pós-12h BRT',
    },
    {
      id: 'vwap-daily',
      label: 'VWAP Diária Ativa',
      group: 'VWAP',
      price: roundToHalfTick(vwapDailyLast),
      tone: 'accent',
      description: 'Preço médio ponderado por volume intraday',
    },
    {
      id: 'vtc-center',
      label: 'Trava VTC Central (PTAX+FRP0)',
      group: 'VTC',
      price: vtc.travaVtc,
      tone: 'fair',
      description: 'Eixo central da trava estrangeira das 10h15',
    },
    {
      id: 'paridade-min',
      label: 'Mínima Paridade PTAX',
      group: 'PARIDADE',
      price: paridade.minimaParidade,
      tone: 'support',
      description: 'Piso da paridade com Delta aplicado',
    },
    {
      id: 'ext1-low',
      label: 'Extremo 1 Baixa (Mín D-1)',
      group: 'EXTREMO',
      price: extremos.extremo1Baixa,
      tone: 'support',
      description: 'Mínima oficial da sessão anterior',
    },
    {
      id: 'sigma-10-low',
      label: 'Mínima Provável (-1σ)',
      group: 'STAT',
      price: sigma.minimaProvavel10,
      tone: 'support',
      description: '1º suporte estatístico diário',
    },
    {
      id: 'vtc-1-low',
      label: 'Trava1 Baixa (Barreira VTC)',
      group: 'VTC',
      price: vtc.trava1Baixa,
      tone: 'support',
      description: 'Início da defesa compradora VTC',
    },
    {
      id: 'vtc-1-high',
      label: 'Trava1 Alta (Barreira VTC)',
      group: 'VTC',
      price: vtc.trava1Alta,
      tone: 'support',
      description: 'Barreira compradora estrangeira · delta alta vol',
    },
    {
      id: 'sigma-15-low',
      label: 'Mínima Extrema (-1.5σ)',
      group: 'STAT',
      price: sigma.minimaExtrema15,
      tone: 'support',
      description: 'Zona estatística de exaustão vendedora (20d log σ)',
    },
    {
      id: 'ext2-low',
      label: 'Extremo 2 Baixa (Institucional)',
      group: 'EXTREMO',
      price: extremos.extremo2Baixa,
      tone: 'support',
      description: 'Projeção inferior baseada na amplitude D-1',
    },
    {
      id: 'ext3-low',
      label: 'Extremo 3 Baixa (Exaustão)',
      group: 'EXTREMO',
      price: extremos.extremo3Baixa,
      tone: 'support',
      description: 'Extensão máxima -3.5 pts abaixo do Extremo 2',
    },
  ];

  if (b3Bridge.ajusteAnterior !== null) {
    items.push({
      id: 'b3-ajuste',
      label: 'Ajuste Anterior B3 (RTD)',
      group: 'PARIDADE',
      price: roundToHalfTick(b3Bridge.ajusteAnterior),
      tone: 'fair',
      description: 'Ajuste oficial enviado pela ponte MT5/RTD',
    });
  }

  return items.sort((a, b) => b.price - a.price);
}
