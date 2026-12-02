import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import type {
  B3BridgeTick,
  BcbData,
  Candle5m,
  DiCurveNode,
  DomOrderLevel,
  ExtremosInputs,
  MacroQuote,
  ParidadeInputs,
  RoutineStatus,
  TerminalStatePayload,
  Timeframe,
  VtcInputs,
} from './src/types/terminal.ts';
import {
  buildLevelsLadder,
  computeDiWeighted,
  computeExtremos,
  computeLockoutStatus,
  computeMacroDiagnostic,
  computeParidade,
  computePtaxPreviewsWithBands,
  computeSigmaBands,
  computeTechnicalAnalysis,
  computeVtc,
  normalizeToB3Points,
  roundToHalfTick,
} from './src/lib/quantEngine.ts';
import {
  fetchBcbData,
  fetchCandlesForTimeframe,
  fetchGlobalQuotesAndChart,
  getBrtParts,
  getDailyMacroCalendar,
} from './server/dataFetcher.ts';

const PORT = 3000;

interface ServerState {
  quotes: MacroQuote[];
  bcb: BcbData;
  sigmaDailyPct: number;
  candlesByTf: Partial<Record<Timeframe, Candle5m[]>>;
  activeTimeframe: Timeframe;
  b3Bridge: B3BridgeTick;
  paridadeInputs: ParidadeInputs;
  extremosInputs: ExtremosInputs;
  vtcInputs: VtcInputs;
  diCurve: DiCurveNode[];
  testLockoutOverride: boolean;
  routines: RoutineStatus[];
  lastUpdatedIso: string;
}

const VALID_TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

const state: ServerState = {
  quotes: [],
  bcb: {
    ptaxVendaD1: 5.5872,
    ptaxCompraD1: 5.5866,
    ptaxData: 'D-1',
    selicMeta: 14.25,
    cdiDiario: 14.15,
    ipcaMensal: 0.44,
    focusCambio: 5.65,
    ptaxPrevias: [],
    source: 'FALLBACK',
  },
  sigmaDailyPct: 0.78,
  candlesByTf: {},
  activeTimeframe: 'M1',
  b3Bridge: {
    wdoLast: null,
    dolLast: null,
    ajusteAnterior: null,
    vwapB3: null,
    frp0: null,
    di1Rate: null,
    domBids: [],
    domAsks: [],
    aggressionBuy: null,
    aggressionSell: null,
    source: 'Aguardando MT5 / ProfitChart RTD',
    receivedAt: null,
  },
  paridadeInputs: {
    fechamentoAnteriorDol: 5548.3,
    variacaoDxy: 0.25,
    taxaDi: 14.15,
    contratoDiAtivo: 'DI1F27',
    dolarComercial: 5.5922,
    diasVencimentoDi: 15,
    diasUteisAno: 252,
    delta: 24,
    frp0Casado: 22.5,
    diaRolagem: false,
  },
  extremosInputs: {
    maxAnterior: 5619.5,
    minAnterior: 5543.5,
  },
  vtcInputs: {
    ptaxVista10h: 5546.0,
    frp0FiveMin: 22.5,
    diAnual: 10.0,
    deltaBaixaVol: 8.41,
    deltaAltaVol: 8.5,
  },
  diCurve: [
    { contrato: 'DI1F26', taxa: 14.22, peso: 22, variacaoBps: 4 },
    { contrato: 'DI1F27', taxa: 14.68, peso: 25, variacaoBps: 7 },
    { contrato: 'DI1F28', taxa: 14.85, peso: 18, variacaoBps: 9 },
    { contrato: 'DI1F29', taxa: 14.72, peso: 14, variacaoBps: 8 },
    { contrato: 'DI1F31', taxa: 14.54, peso: 12, variacaoBps: 6 },
    { contrato: 'DI1F33', taxa: 14.41, peso: 9, variacaoBps: 5 },
  ],
  testLockoutOverride: false,
  routines: [
    { timeBrt: '07:45', label: 'Panorama Macro Pré-Abertura', completed: false, lastRun: null },
    { timeBrt: '09:00', label: 'Abertura B3 · Trava DXY & FRP0', completed: false, lastRun: null },
    { timeBrt: '10:00', label: '1ª Prévia PTAX & Cálculo VTC', completed: false, lastRun: null },
    { timeBrt: '10:30', label: 'Calibração Pós-Abertura NYSE', completed: false, lastRun: null },
  ],
  lastUpdatedIso: new Date().toISOString(),
};

let refreshPromise: Promise<void> | null = null;

async function refreshMarketData(reason = 'manual', tf: Timeframe = state.activeTimeframe): Promise<void> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const [bcbData, marketData] = await Promise.all([
        fetchBcbData(),
        fetchGlobalQuotesAndChart(tf),
      ]);
      state.bcb = bcbData;
      state.quotes = marketData.quotes;
      state.sigmaDailyPct = marketData.sigmaDailyPct;

      if (state.b3Bridge.wdoLast === null || !state.candlesByTf[tf]?.length) {
        state.candlesByTf[tf] = marketData.candles5m;
      }
      if (tf !== 'M1' && (state.b3Bridge.wdoLast === null || !state.candlesByTf.M1?.length)) {
        const spot = marketData.quotes.find((q) => q.symbol === 'USDBRL=X')?.price ?? 5.5922;
        const anchorPts = normalizeToB3Points(spot) + state.paridadeInputs.frp0Casado;
        state.candlesByTf.M1 = await fetchCandlesForTimeframe(anchorPts, 'M1');
      }

      const dxyQuote = marketData.quotes.find((q) => q.symbol === 'DX-Y.NYB');
      const spotQuote = marketData.quotes.find((q) => q.symbol === 'USDBRL=X');
      if (dxyQuote && reason === 'boot') {
        state.paridadeInputs.variacaoDxy = dxyQuote.changePct;
      }
      if (spotQuote && reason === 'boot') {
        state.paridadeInputs.dolarComercial = spotQuote.price;
        const pts = roundToHalfTick(normalizeToB3Points(spotQuote.price));
        state.paridadeInputs.fechamentoAnteriorDol = pts;
        state.extremosInputs.maxAnterior = roundToHalfTick(pts + 36.0);
        state.extremosInputs.minAnterior = roundToHalfTick(pts - 36.0);
        state.vtcInputs.ptaxVista10h = pts;
      }
      if (bcbData.cdiDiario && reason === 'boot') {
        state.paridadeInputs.taxaDi = bcbData.cdiDiario;
      }
      state.lastUpdatedIso = new Date().toISOString();
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

function buildTerminalPayload(tf: Timeframe = state.activeTimeframe): TerminalStatePayload {
  const brt = getBrtParts();
  const calendar = getDailyMacroCalendar();
  const lockout = computeLockoutStatus(calendar, brt.minutesOfDay, state.testLockoutOverride);

  const paridade = computeParidade(state.paridadeInputs, state.quotes, state.bcb);
  const extremos = computeExtremos(state.extremosInputs);
  const vtc = computeVtc(state.vtcInputs);

  const candles = state.candlesByTf[tf] ?? state.candlesByTf.M5 ?? [];
  const lastCandleClose = candles[candles.length - 1]?.close ?? paridade.precoJustoParidade;
  const currentWdoPrice = state.b3Bridge.wdoLast ?? lastCandleClose;

  const diWeighted = computeDiWeighted(
    state.diCurve,
    paridade.precoJustoFrp0 || paridade.precoJustoParidade,
    currentWdoPrice,
    brt.hour
  );

  const equilibrio =
    state.b3Bridge.ajusteAnterior ??
    (paridade.diaRolagem ? paridade.precoJustoFrp0 : paridade.precoJustoParidade);
  const sigma = computeSigmaBands(equilibrio, state.sigmaDailyPct);

  const bcbWithBands: BcbData = {
    ...state.bcb,
    ptaxPrevias: computePtaxPreviewsWithBands(
      state.bcb.ptaxPrevias,
      paridade.taxaOverPct,
      state.sigmaDailyPct
    ),
  };

  const m1Candles = state.candlesByTf.M1 ?? candles;
  const technicals = computeTechnicalAnalysis(
    candles,
    sigma,
    extremos,
    vtc,
    lockout,
    state.b3Bridge,
    m1Candles
  );

  const diagnostic = computeMacroDiagnostic(state.quotes, currentWdoPrice, equilibrio);
  const vwapLast =
    state.b3Bridge.vwapB3 ??
    technicals.vwapDaily[technicals.vwapDaily.length - 1]?.value ??
    equilibrio;

  const levels = buildLevelsLadder(
    sigma,
    paridade,
    extremos,
    vtc,
    diWeighted,
    state.b3Bridge,
    vwapLast
  );

  // Mark scheduled routines up to current BRT time
  const routines = state.routines.map((r) => {
    const [hh, mm] = r.timeBrt.split(':').map(Number);
    const rMin = hh * 60 + mm;
    return {
      ...r,
      completed: r.completed || brt.minutesOfDay >= rMin,
      lastRun: r.lastRun ?? (brt.minutesOfDay >= rMin ? `${brt.dateBr} ${r.timeBrt} BRT` : null),
    };
  });

  return {
    updatedAt: state.lastUpdatedIso,
    brtClock: `${brt.dateBr} · ${brt.clockStr} BRT`,
    timeframe: tf,
    quotes: state.quotes,
    bcb: bcbWithBands,
    b3Bridge: state.b3Bridge,
    paridadeInputs: state.paridadeInputs,
    extremosInputs: state.extremosInputs,
    vtcInputs: state.vtcInputs,
    diCurve: state.diCurve,
    paridade,
    extremos,
    vtc,
    diWeighted,
    sigma,
    levels,
    candles,
    technicals,
    diagnostic,
    calendar,
    lockout,
    routines,
    testLockoutOverride: state.testLockoutOverride,
  };
}

function isFiniteInRange(val: unknown, min: number, max: number): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max;
}

async function startServer(): Promise<void> {
  await refreshMarketData('boot');

  // Automated BRT scheduler polling every 60s for 07:45, 09:00, 10:00, 10:30 BRT
  setInterval(() => {
    const brt = getBrtParts();
    const hhmm = `${String(brt.hour).padStart(2, '0')}:${String(brt.minute).padStart(2, '0')}`;
    const targetRoutine = state.routines.find((r) => r.timeBrt === hhmm);
    if (targetRoutine) {
      targetRoutine.completed = true;
      targetRoutine.lastRun = `${brt.dateBr} ${hhmm} BRT`;
      void refreshMarketData(`routine-${hhmm}`);
    }
  }, 60_000);

  const app = express();
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/terminal-state', async (req, res) => {
    try {
      const rawTf = typeof req.query.tf === 'string' ? req.query.tf.toUpperCase() : state.activeTimeframe;
      const tf: Timeframe = VALID_TIMEFRAMES.includes(rawTf as Timeframe)
        ? (rawTf as Timeframe)
        : state.activeTimeframe;
      state.activeTimeframe = tf;

      if (req.query.refresh === '1') {
        await refreshMarketData('user', tf);
      } else {
        const spot = state.quotes.find((q) => q.symbol === 'USDBRL=X')?.price ?? 5.5922;
        const anchorPts = normalizeToB3Points(spot) + state.paridadeInputs.frp0Casado;
        if (!state.candlesByTf[tf]?.length) {
          state.candlesByTf[tf] = await fetchCandlesForTimeframe(anchorPts, tf);
        }
        if (!state.candlesByTf.M1?.length) {
          state.candlesByTf.M1 = await fetchCandlesForTimeframe(anchorPts, 'M1');
        }
      }

      res.json(buildTerminalPayload(tf));
    } catch {
      res.status(500).json({ error: 'Falha ao montar estado quantitativo do terminal.' });
    }
  });

  app.post('/api/params', (req, res) => {
    try {
      const body = req.body as Record<string, unknown>;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Payload inválido.' });
        return;
      }

      if (body.paridadeInputs && typeof body.paridadeInputs === 'object') {
        const p = body.paridadeInputs as Partial<ParidadeInputs>;
        if (isFiniteInRange(p.fechamentoAnteriorDol, 1000, 15000)) {
          state.paridadeInputs.fechamentoAnteriorDol = p.fechamentoAnteriorDol;
        }
        if (isFiniteInRange(p.variacaoDxy, -15, 15)) {
          state.paridadeInputs.variacaoDxy = p.variacaoDxy;
        }
        if (isFiniteInRange(p.taxaDi, 0, 50)) {
          state.paridadeInputs.taxaDi = p.taxaDi;
        }
        if (typeof p.contratoDiAtivo === 'string' && /^[A-Z0-9]{4,10}$/.test(p.contratoDiAtivo)) {
          state.paridadeInputs.contratoDiAtivo = p.contratoDiAtivo;
        }
        if (isFiniteInRange(p.dolarComercial, 1, 20000)) {
          state.paridadeInputs.dolarComercial = p.dolarComercial;
        }
        if (isFiniteInRange(p.diasVencimentoDi, 0, 252)) {
          state.paridadeInputs.diasVencimentoDi = Math.round(p.diasVencimentoDi);
        }
        if (isFiniteInRange(p.diasUteisAno, 200, 366)) {
          state.paridadeInputs.diasUteisAno = Math.round(p.diasUteisAno);
        }
        if (isFiniteInRange(p.delta, 0, 300)) {
          state.paridadeInputs.delta = p.delta;
        }
        if (isFiniteInRange(p.frp0Casado, -150, 250)) {
          state.paridadeInputs.frp0Casado = p.frp0Casado;
        }
        if (typeof p.diaRolagem === 'boolean') {
          state.paridadeInputs.diaRolagem = p.diaRolagem;
        }
      }

      if (body.extremosInputs && typeof body.extremosInputs === 'object') {
        const e = body.extremosInputs as Partial<ExtremosInputs>;
        if (isFiniteInRange(e.maxAnterior, 1000, 15000)) {
          state.extremosInputs.maxAnterior = e.maxAnterior;
        }
        if (isFiniteInRange(e.minAnterior, 1000, 15000)) {
          state.extremosInputs.minAnterior = e.minAnterior;
        }
      }

      if (body.vtcInputs && typeof body.vtcInputs === 'object') {
        const v = body.vtcInputs as Partial<VtcInputs>;
        if (isFiniteInRange(v.ptaxVista10h, 1, 15000)) {
          state.vtcInputs.ptaxVista10h = v.ptaxVista10h;
        }
        if (isFiniteInRange(v.frp0FiveMin, -150, 250)) {
          state.vtcInputs.frp0FiveMin = v.frp0FiveMin;
        }
        if (isFiniteInRange(v.diAnual, 0, 50)) {
          state.vtcInputs.diAnual = v.diAnual;
        }
        if (isFiniteInRange(v.deltaBaixaVol, 0.5, 80)) {
          state.vtcInputs.deltaBaixaVol = v.deltaBaixaVol;
        }
        if (isFiniteInRange(v.deltaAltaVol, 0.5, 80)) {
          state.vtcInputs.deltaAltaVol = v.deltaAltaVol;
        }
      }

      if (Array.isArray(body.diCurve)) {
        const sanitizedCurve: DiCurveNode[] = [];
        for (const item of body.diCurve.slice(0, 12)) {
          if (
            item &&
            typeof item === 'object' &&
            typeof item.contrato === 'string' &&
            /^[A-Z0-9]{4,10}$/.test(item.contrato) &&
            isFiniteInRange(item.taxa, 0, 40) &&
            isFiniteInRange(item.peso, 0, 100) &&
            isFiniteInRange(item.variacaoBps, -300, 300)
          ) {
            sanitizedCurve.push({
              contrato: item.contrato,
              taxa: item.taxa,
              peso: item.peso,
              variacaoBps: item.variacaoBps,
            });
          }
        }
        if (sanitizedCurve.length > 0) {
          state.diCurve = sanitizedCurve;
        }
      }

      if (typeof body.testLockoutOverride === 'boolean') {
        state.testLockoutOverride = body.testLockoutOverride;
      }

      res.json(buildTerminalPayload());
    } catch {
      res.status(400).json({ error: 'Não foi possível validar os parâmetros informados.' });
    }
  });

  // Plug-and-play B3 Bridge endpoint for Windows MetaTrader 5 / Excel RTD / ProfitChart
  app.post('/api/b3-tick', (req, res) => {
    try {
      const expectedToken = (process.env.BRIDGE_TOKEN ?? '').trim();
      if (expectedToken.length > 0) {
        const providedHeader = req.header('x-bridge-token') ?? '';
        const a = Buffer.from(providedHeader.trim(), 'utf8');
        const b = Buffer.from(expectedToken, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.status(401).json({ error: 'Token do Bridge B3 inválido ou ausente.' });
          return;
        }
      }

      const body = req.body as Record<string, unknown>;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Payload de tick inválido.' });
        return;
      }

      const wdo = body.wdo_last ?? body.wdoLast;
      const dol = body.dol_last ?? body.dolLast;
      const ajuste = body.ajuste_anterior ?? body.ajusteAnterior;
      const vwap = body.vwap ?? body.vwapB3;
      const frp0 = body.frp0;
      const di1 = body.di1_rate ?? body.di1Rate;
      const domBidsRaw = body.dom_bids ?? body.domBids;
      const domAsksRaw = body.dom_asks ?? body.domAsks;
      const aggBuy = body.aggression_buy ?? body.aggressionBuy;
      const aggSell = body.aggression_sell ?? body.aggressionSell;
      const bookSymbol = typeof body.book_symbol === 'string' ? body.book_symbol.slice(0, 16) : '';
      const simulateTrigger = body.simulate_trigger;
      const source = typeof body.source === 'string' ? body.source.slice(0, 48) : 'MT5 / RTD Bridge';

      const sanitizeDomLevels = (raw: unknown): DomOrderLevel[] | undefined => {
        if (!Array.isArray(raw)) return undefined;
        const clean: DomOrderLevel[] = [];
        for (const item of raw.slice(0, 20)) {
          if (
            item &&
            typeof item === 'object' &&
            isFiniteInRange((item as { price?: unknown }).price, 1000, 15000) &&
            isFiniteInRange((item as { qty?: unknown }).qty, 0, 500000)
          ) {
            clean.push({
              price: roundToHalfTick((item as { price: number }).price),
              qty: Math.round((item as { qty: number }).qty),
            });
          }
        }
        return clean;
      };

      const cleanBids = sanitizeDomLevels(domBidsRaw);
      const cleanAsks = sanitizeDomLevels(domAsksRaw);
      if (cleanBids !== undefined) state.b3Bridge.domBids = cleanBids;
      if (cleanAsks !== undefined) state.b3Bridge.domAsks = cleanAsks;
      if (isFiniteInRange(aggBuy, 0, 1_000_000)) state.b3Bridge.aggressionBuy = Math.round(aggBuy);
      if (isFiniteInRange(aggSell, 0, 1_000_000)) state.b3Bridge.aggressionSell = Math.round(aggSell);

      if (isFiniteInRange(dol, 1000, 15000)) state.b3Bridge.dolLast = roundToHalfTick(dol);
      if (isFiniteInRange(ajuste, 1000, 15000)) state.b3Bridge.ajusteAnterior = roundToHalfTick(ajuste);
      if (isFiniteInRange(vwap, 1000, 15000)) state.b3Bridge.vwapB3 = roundToHalfTick(vwap);
      if (isFiniteInRange(frp0, -150, 250)) {
        state.b3Bridge.frp0 = roundToHalfTick(frp0);
        state.paridadeInputs.frp0Casado = roundToHalfTick(frp0);
      }
      if (isFiniteInRange(di1, 0, 50)) {
        state.b3Bridge.di1Rate = di1;
        state.paridadeInputs.taxaDi = di1;
      }

      const activeCandles = state.candlesByTf[state.activeTimeframe] ?? [];
      const m1List = state.candlesByTf.M1 ?? [];

      const tfStepSec: Record<Timeframe, number> = {
        M1: 60,
        M5: 300,
        M15: 900,
        H1: 3600,
        H4: 14400,
        D1: 86400,
      };

      const applyTickToList = (list: Candle5m[], stepSec: number, maxBars: number, priceVal: number) => {
        if (list.length === 0) return;
        const last = list[list.length - 1];
        const nowSec = Math.floor(Date.now() / 1000);
        const bucket = nowSec - (nowSec % stepSec);
        if (bucket > last.time) {
          list.push({
            time: bucket,
            open: last.close,
            high: Math.max(last.close, priceVal),
            low: Math.min(last.close, priceVal),
            close: priceVal,
            volume: 1650,
          });
          if (list.length > maxBars) list.shift();
        } else {
          last.close = priceVal;
          last.high = Math.max(last.high, priceVal);
          last.low = Math.min(last.low, priceVal);
          last.volume += 350;
        }
      };

      if (wdo !== undefined && wdo !== null) {
        if (!isFiniteInRange(wdo, 1000, 15000)) {
          res.status(400).json({ error: 'Valor wdo_last fora da faixa válida (1000-15000).' });
          return;
        }
        const rounded = roundToHalfTick(wdo);
        state.b3Bridge.wdoLast = rounded;
        applyTickToList(activeCandles, tfStepSec[state.activeTimeframe] ?? 60, state.activeTimeframe === 'M1' ? 480 : 140, rounded);
        if (state.activeTimeframe !== 'M1') {
          applyTickToList(m1List, 60, 480, rounded);
        }
      }

      if ((simulateTrigger === 'COMPRA' || simulateTrigger === 'VENDA') && activeCandles.length >= 28) {
        const paridade = computeParidade(state.paridadeInputs, state.quotes, state.bcb);
        const eq = state.b3Bridge.ajusteAnterior ?? paridade.precoJustoParidade;
        const sigma = computeSigmaBands(eq, state.sigmaDailyPct);
        const prev3 = activeCandles[activeCandles.length - 4];
        const prev2 = activeCandles[activeCandles.length - 3];
        const prev1 = activeCandles[activeCandles.length - 2];
        const last = activeCandles[activeCandles.length - 1];
        const avgVol =
          activeCandles.slice(-20).reduce((a, c) => a + c.volume, 0) / 20;

        if (simulateTrigger === 'COMPRA') {
          const bandLow = roundToHalfTick(sigma.minimaProvavel10 - 2.0);
          const targetClose = roundToHalfTick(sigma.minimaProvavel10 + 1.5);
          prev3.high = Math.max(prev3.high, roundToHalfTick(sigma.equilibrio));
          prev3.close = roundToHalfTick(bandLow + 4.0);
          prev2.open = prev3.close;
          prev2.close = roundToHalfTick(bandLow + 1.5);
          prev2.low = roundToHalfTick(bandLow + 0.5);
          prev1.open = prev2.close;
          prev1.low = bandLow - 2.0;
          prev1.close = roundToHalfTick(bandLow - 0.5);
          prev1.high = prev1.open + 0.5;

          last.open = prev1.close;
          last.low = bandLow - 6.0;
          last.close = targetClose;
          last.high = roundToHalfTick(targetClose + 0.5);
          last.volume = Math.round(avgVol * 2.25);

          state.b3Bridge.wdoLast = targetClose;
          state.b3Bridge.domBids = [
            { price: targetClose - 0.5, qty: 680 },
            { price: targetClose - 1.0, qty: 840 },
          ];
          state.b3Bridge.domAsks = [{ price: targetClose + 0.5, qty: 140 }];
        } else {
          const bandHigh = roundToHalfTick(sigma.maximaProvavel10 + 2.0);
          const targetClose = roundToHalfTick(sigma.maximaProvavel10 - 1.5);
          prev3.low = Math.min(prev3.low, roundToHalfTick(sigma.equilibrio));
          prev3.close = roundToHalfTick(bandHigh - 4.0);
          prev2.open = prev3.close;
          prev2.close = roundToHalfTick(bandHigh - 1.5);
          prev2.high = roundToHalfTick(bandHigh - 0.5);
          prev1.open = prev2.close;
          prev1.high = bandHigh + 2.0;
          prev1.close = roundToHalfTick(bandHigh + 0.5);
          prev1.low = prev1.open - 0.5;

          last.open = prev1.close;
          last.high = bandHigh + 6.0;
          last.close = targetClose;
          last.low = roundToHalfTick(targetClose - 0.5);
          last.volume = Math.round(avgVol * 2.25);

          state.b3Bridge.wdoLast = targetClose;
          state.b3Bridge.domAsks = [
            { price: targetClose + 0.5, qty: 720 },
            { price: targetClose + 1.0, qty: 910 },
          ];
          state.b3Bridge.domBids = [{ price: targetClose - 0.5, qty: 150 }];
        }
      }

      state.b3Bridge.source = bookSymbol ? `${source} (${bookSymbol})` : source;
      state.b3Bridge.receivedAt = new Date().toISOString();
      state.lastUpdatedIso = new Date().toISOString();

      res.json({ ok: true, bridge: state.b3Bridge });
    } catch {
      res.status(400).json({ error: 'Erro ao processar tick B3.' });
    }
  });

  // Expose Docker FastAPI source files for inspection/download inside Tab 3
  app.get('/api/docker-files', (_req, res) => {
    try {
      const baseDir = path.resolve(process.cwd(), 'docker-fastapi');
      if (!fs.existsSync(baseDir)) {
        res.json({ files: [] });
        return;
      }
      const allowedNames = [
        'MANUAL_DEPLOY_VPS_B3.md',
        'docker-compose.yml',
        'Dockerfile',
        'requirements.txt',
        'main.py',
        'data_fetcher.py',
        'quant_engine.py',
        'mt5_rtd_bridge.py',
        'static/index.html',
      ];
      const files = allowedNames
        .map((rel) => {
          const resolved = path.resolve(baseDir, rel);
          if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
            return null;
          }
          return {
            path: rel,
            content: fs.readFileSync(resolved, 'utf8'),
          };
        })
        .filter((f): f is { path: string; content: string } => f !== null);

      res.json({ files });
    } catch {
      res.status(500).json({ error: 'Não foi possível listar o pacote Docker.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WDO Quant Terminal listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
