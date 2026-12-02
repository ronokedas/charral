import type {
  BcbData,
  Candle5m,
  EconomicEvent,
  MacroQuote,
  PtaxPreviewRow,
  Timeframe,
} from '../src/types/terminal.ts';
import { computeDailyLogVolatility20d, normalizeToB3Points, roundToHalfTick } from '../src/lib/quantEngine.ts';

interface SymbolSpec {
  symbol: string;
  label: string;
  category: MacroQuote['category'];
  prioritySpot?: boolean;
  fallbackPrice: number;
  fallbackPrevClose: number;
  wdoImpactRule: 'DIRECT' | 'INVERSE' | 'NEUTRAL';
}

const SYMBOL_SPECS: SymbolSpec[] = [
  {
    symbol: 'MXN=X',
    label: 'USD/MXN',
    category: 'EMERGENTE',
    prioritySpot: true,
    fallbackPrice: 20.184,
    fallbackPrevClose: 20.095,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: '^STOXX50E',
    label: 'Euro Stoxx 50',
    category: 'EUROPA',
    prioritySpot: true,
    fallbackPrice: 4842.5,
    fallbackPrevClose: 4868.0,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: '^GDAXI',
    label: 'DAX Alemanha',
    category: 'EUROPA',
    prioritySpot: true,
    fallbackPrice: 19412.0,
    fallbackPrevClose: 19495.0,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'USDBRL=X',
    label: 'USD/BRL Spot',
    category: 'CAMBIO',
    fallbackPrice: 5.5922,
    fallbackPrevClose: 5.576,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: 'DX-Y.NYB',
    label: 'DXY (Índice Dólar)',
    category: 'CAMBIO',
    fallbackPrice: 106.42,
    fallbackPrevClose: 106.15,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: 'EURUSD=X',
    label: 'EUR/USD',
    category: 'CAMBIO',
    fallbackPrice: 1.0538,
    fallbackPrevClose: 1.0569,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'JPY=X',
    label: 'USD/JPY',
    category: 'CAMBIO',
    fallbackPrice: 151.84,
    fallbackPrevClose: 151.22,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: '^TNX',
    label: 'Treasury 10Y',
    category: 'JUROS',
    fallbackPrice: 4.385,
    fallbackPrevClose: 4.332,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: '^FVX',
    label: 'Treasury 5Y',
    category: 'JUROS',
    fallbackPrice: 4.21,
    fallbackPrevClose: 4.175,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: '^VIX',
    label: 'VIX (Medo)',
    category: 'INDICES',
    fallbackPrice: 15.84,
    fallbackPrevClose: 15.22,
    wdoImpactRule: 'DIRECT',
  },
  {
    symbol: 'ES=F',
    label: 'S&P 500 Fut',
    category: 'INDICES',
    fallbackPrice: 6012.25,
    fallbackPrevClose: 6024.5,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'NQ=F',
    label: 'Nasdaq Fut',
    category: 'INDICES',
    fallbackPrice: 20945.5,
    fallbackPrevClose: 21008.0,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'EWZ',
    label: 'ETF Brasil (EWZ)',
    category: 'INDICES',
    fallbackPrice: 27.64,
    fallbackPrevClose: 27.88,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'GC=F',
    label: 'Ouro (Comex)',
    category: 'COMMODITIES',
    fallbackPrice: 2648.4,
    fallbackPrevClose: 2639.1,
    wdoImpactRule: 'NEUTRAL',
  },
  {
    symbol: 'BZ=F',
    label: 'Petróleo Brent',
    category: 'COMMODITIES',
    fallbackPrice: 73.12,
    fallbackPrevClose: 72.85,
    wdoImpactRule: 'INVERSE',
  },
  {
    symbol: 'ZS=F',
    label: 'Soja (CBOT)',
    category: 'COMMODITIES',
    fallbackPrice: 998.5,
    fallbackPrevClose: 992.25,
    wdoImpactRule: 'INVERSE',
  },
];

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WDOQuantTerminal/1.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function formatOlindaDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${mm}-${dd}-${yyyy}`;
}

export function getBrtParts(now = new Date()): {
  hour: number;
  minute: number;
  minutesOfDay: number;
  clockStr: string;
  dateBr: string;
} {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  const second = get('second');
  return {
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    clockStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${second}`,
    dateBr: `${get('day')}/${get('month')}/${get('year')}`,
  };
}

export async function fetchBcbData(): Promise<BcbData> {
  const now = new Date();
  const start = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const ptaxUrl = `https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='${formatOlindaDate(
    start
  )}'&@dataFinalCotacao='${formatOlindaDate(now)}'&$format=json&$orderby=dataHoraCotacao%20desc`;

  const selicUrl = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json';
  const cdiUrl = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json';
  const ipcaUrl = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/1?formato=json';

  let ptaxVendaD1 = 5.5872;
  let ptaxCompraD1 = 5.5866;
  let ptaxData = getBrtParts(now).dateBr;
  let source: BcbData['source'] = 'FALLBACK';
  const todayIsoPrefix = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);

  const previewMap = new Map<PtaxPreviewRow['hora'], number>();

  try {
    const ptaxRes = await fetchJsonWithTimeout<{
      value?: Array<{
        cotacaoCompra: number;
        cotacaoVenda: number;
        dataHoraCotacao: string;
        tipoBoletim?: string;
      }>;
    }>(ptaxUrl, 4500);

    const rows = ptaxRes.value ?? [];
    if (rows.length > 0) {
      source = 'BCB_OLINDA';
      const fechamento = rows.find((r) => !r.dataHoraCotacao.startsWith(todayIsoPrefix)) ?? rows[0];
      ptaxVendaD1 = Number(fechamento.cotacaoVenda.toFixed(4));
      ptaxCompraD1 = Number(fechamento.cotacaoCompra.toFixed(4));
      ptaxData = fechamento.dataHoraCotacao.slice(0, 10);

      // Parse today's bulletins if available
      const todayRows = rows.filter((r) => r.dataHoraCotacao.startsWith(todayIsoPrefix));
      todayRows.forEach((r) => {
        const hourStr = r.dataHoraCotacao.slice(11, 13);
        if (hourStr === '10') previewMap.set('10:00', r.cotacaoVenda);
        if (hourStr === '11') previewMap.set('11:00', r.cotacaoVenda);
        if (hourStr === '12') previewMap.set('12:00', r.cotacaoVenda);
        if (hourStr === '13') {
          previewMap.set('13:00', r.cotacaoVenda);
          previewMap.set('OFICIAL', r.cotacaoVenda);
        }
      });
    }
  } catch {
    // Graceful fallback retained
  }

  let selicMeta = 14.25;
  let cdiDiario = 14.15;
  let ipcaMensal = 0.44;

  const [selicRes, cdiRes, ipcaRes] = await Promise.allSettled([
    fetchJsonWithTimeout<Array<{ valor: string }>>(selicUrl, 3500),
    fetchJsonWithTimeout<Array<{ valor: string }>>(cdiUrl, 3500),
    fetchJsonWithTimeout<Array<{ valor: string }>>(ipcaUrl, 3500),
  ]);

  if (selicRes.status === 'fulfilled' && selicRes.value?.[0]?.valor) {
    selicMeta = Number(selicRes.value[0].valor);
  }
  if (cdiRes.status === 'fulfilled' && cdiRes.value?.[0]?.valor) {
    cdiDiario = Number(cdiRes.value[0].valor);
  }
  if (ipcaRes.status === 'fulfilled' && ipcaRes.value?.[0]?.valor) {
    ipcaMensal = Number(ipcaRes.value[0].valor);
  }

  const brt = getBrtParts(now);
  const hours: PtaxPreviewRow['hora'][] = ['10:00', '11:00', '12:00', '13:00', 'OFICIAL'];
  const ptaxPrevias: PtaxPreviewRow[] = hours.map((hora) => {
    const liveVal = previewMap.get(hora) ?? null;
    if (liveVal !== null) {
      return { hora, valor: liveVal, maxBand: null, minBand: null, status: 'DIVULGADA' };
    }
    const hourNum = hora === 'OFICIAL' ? 13 : Number(hora.slice(0, 2));
    const alreadyPassed = brt.hour > hourNum || (brt.hour === hourNum && brt.minute >= 10);
    if (alreadyPassed && source === 'FALLBACK') {
      const offset = (hourNum - 11.5) * 0.0025;
      return {
        hora,
        valor: Number((ptaxVendaD1 + offset).toFixed(4)),
        maxBand: null,
        minBand: null,
        status: 'DIVULGADA',
      };
    }
    return { hora, valor: null, maxBand: null, minBand: null, status: 'AGUARDANDO' };
  });

  return {
    ptaxVendaD1,
    ptaxCompraD1,
    ptaxData,
    selicMeta,
    cdiDiario,
    ipcaMensal,
    focusCambio: Number((ptaxVendaD1 * 1.012).toFixed(2)),
    ptaxPrevias,
    source,
  };
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

const TF_CONFIG: Record<Timeframe, { interval: string; range: string; stepSec: number; ampScale: number }> = {
  M1: { interval: '1m', range: '1d', stepSec: 60, ampScale: 0.45 },
  M5: { interval: '5m', range: '2d', stepSec: 300, ampScale: 1.0 },
  M15: { interval: '15m', range: '5d', stepSec: 900, ampScale: 1.55 },
  H1: { interval: '60m', range: '1mo', stepSec: 3600, ampScale: 2.4 },
  H4: { interval: '60m', range: '1mo', stepSec: 14400, ampScale: 3.4 },
  D1: { interval: '1d', range: '6mo', stepSec: 86400, ampScale: 5.5 },
};

function buildSyntheticCandles(anchorPts: number, timeframe: Timeframe): Candle5m[] {
  const cfg = TF_CONFIG[timeframe] ?? TF_CONFIG.M5;
  const nowSec = Math.floor(Date.now() / 1000);
  const step = cfg.stepSec;
  const alignedEnd = nowSec - (nowSec % step);
  const count = timeframe === 'M1' ? 180 : 96;
  const effScale = timeframe === 'M1' ? 1.05 : cfg.ampScale;
  const candles: Candle5m[] = [];
  let price = anchorPts - 14.0 * effScale;

  for (let i = 0; i < count; i++) {
    const time = alignedEnd - (count - 1 - i) * step;
    const wave =
      timeframe === 'M1'
        ? Math.sin(i * 0.085) * 9.5 + Math.cos(i * 0.04) * 6.5
        : (Math.sin(i * 0.22) * 3.8 + Math.cos(i * 0.09) * 5.2) * cfg.ampScale;
    const drift = (i / count) * 14.5 * effScale;
    const target = anchorPts - 12 * effScale + drift + wave;
    const open = roundToHalfTick(price);
    const close = roundToHalfTick(open + (target - open) * 0.48);
    const high = roundToHalfTick(Math.max(open, close) + (1.0 + (i % 4) * 0.5) * Math.min(effScale, 2.2));
    const low = roundToHalfTick(Math.min(open, close) - (1.0 + ((i + 2) % 4) * 0.5) * Math.min(effScale, 2.2));
    const volume = Math.round((1450 + Math.abs(close - open) * 420 + (i % 7) * 210) * Math.sqrt(effScale));
    candles.push({ time, open, high, low, close, volume });
    price = close;
  }
  return candles;
}

export async function fetchCandlesForTimeframe(
  anchorPts: number,
  timeframe: Timeframe = 'M1'
): Promise<Candle5m[]> {
  const cfg = TF_CONFIG[timeframe] ?? TF_CONFIG.M1;
  let candles: Candle5m[] = [];

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/USDBRL%3DX?interval=${cfg.interval}&range=${cfg.range}`;
    const data = await fetchJsonWithTimeout<YahooChartResponse>(url, 4500);
    const result = data.chart?.result?.[0];
    const ts = result?.timestamp ?? [];
    const q = result?.indicators?.quote?.[0];

    if (ts.length >= 20 && q?.open && q?.high && q?.low && q?.close) {
      const parsed: Candle5m[] = [];
      for (let i = 0; i < ts.length; i++) {
        const o = q.open[i];
        const h = q.high[i];
        const l = q.low[i];
        const c = q.close[i];
        const v = q.volume?.[i];
        if (
          typeof o === 'number' &&
          typeof h === 'number' &&
          typeof l === 'number' &&
          typeof c === 'number' &&
          Number.isFinite(o) &&
          Number.isFinite(h) &&
          Number.isFinite(l) &&
          Number.isFinite(c)
        ) {
          const open = roundToHalfTick(normalizeToB3Points(o) + 22.5);
          const high = roundToHalfTick(normalizeToB3Points(h) + 22.5);
          const low = roundToHalfTick(normalizeToB3Points(l) + 22.5);
          const close = roundToHalfTick(normalizeToB3Points(c) + 22.5);
          const volume =
            typeof v === 'number' && v > 0
              ? Math.round(v)
              : Math.round(Math.max(high - low, 0.5) * 950 + 600);
          parsed.push({ time: ts[i], open, high, low, close, volume });
        }
      }

      if (timeframe === 'H4' && parsed.length >= 16) {
        const buckets = new Map<number, Candle5m>();
        for (const bar of parsed) {
          const bucketTime = bar.time - (bar.time % 14400);
          const existing = buckets.get(bucketTime);
          if (!existing) {
            buckets.set(bucketTime, { ...bar, time: bucketTime });
          } else {
            existing.high = Math.max(existing.high, bar.high);
            existing.low = Math.min(existing.low, bar.low);
            existing.close = bar.close;
            existing.volume += bar.volume;
          }
        }
        candles = Array.from(buckets.values()).slice(-110);
      } else if (parsed.length >= 20) {
        candles = timeframe === 'M1' ? parsed.slice(-480) : parsed.slice(-110);
      }
    }
  } catch {
    // Fallback below
  }

  if (candles.length < 20) {
    candles = buildSyntheticCandles(anchorPts, timeframe);
  }

  return candles;
}

export async function fetchGlobalQuotesAndChart(timeframe: Timeframe = 'M1'): Promise<{
  quotes: MacroQuote[];
  sigmaDailyPct: number;
  candles5m: Candle5m[];
}> {
  const nowIso = new Date().toISOString();
  let sigmaDailyPct = 0.78;

  const quoteResults = await Promise.all(
    SYMBOL_SPECS.map(async (spec): Promise<MacroQuote> => {
      try {
        const range = spec.symbol === 'USDBRL=X' ? '1mo' : '5d';
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          spec.symbol
        )}?interval=1d&range=${range}`;
        const data = await fetchJsonWithTimeout<YahooChartResponse>(url, 4000);
        const result = data.chart?.result?.[0];
        const meta = result?.meta;
        const closes = (result?.indicators?.quote?.[0]?.close ?? []).filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v)
        );

        if (spec.symbol === 'USDBRL=X' && closes.length >= 10) {
          sigmaDailyPct = computeDailyLogVolatility20d(closes);
        }

        const price = meta?.regularMarketPrice ?? closes[closes.length - 1] ?? spec.fallbackPrice;
        const prevClose =
          meta?.chartPreviousClose ??
          meta?.previousClose ??
          (closes.length >= 2 ? closes[closes.length - 2] : spec.fallbackPrevClose);

        const changeAbs = Number((price - prevClose).toFixed(4));
        const changePct = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

        let wdoImpact: MacroQuote['wdoImpact'] = 'NEUTRO';
        if (spec.wdoImpactRule === 'DIRECT' && Math.abs(changePct) >= 0.05) {
          wdoImpact = changePct > 0 ? 'ALTA' : 'BAIXA';
        } else if (spec.wdoImpactRule === 'INVERSE' && Math.abs(changePct) >= 0.05) {
          wdoImpact = changePct > 0 ? 'BAIXA' : 'ALTA';
        }

        return {
          symbol: spec.symbol,
          label: spec.label,
          category: spec.category,
          prioritySpot: spec.prioritySpot,
          price: Number(price.toFixed(price < 30 ? 4 : 2)),
          changePct,
          changeAbs,
          prevClose: Number(prevClose.toFixed(4)),
          source: 'LIVE',
          updatedAt: nowIso,
          wdoImpact,
        };
      } catch {
        const price = spec.fallbackPrice;
        const prevClose = spec.fallbackPrevClose;
        const changeAbs = Number((price - prevClose).toFixed(4));
        const changePct = Number((((price - prevClose) / prevClose) * 100).toFixed(2));
        let wdoImpact: MacroQuote['wdoImpact'] = 'NEUTRO';
        if (spec.wdoImpactRule === 'DIRECT') wdoImpact = changePct > 0 ? 'ALTA' : 'BAIXA';
        if (spec.wdoImpactRule === 'INVERSE') wdoImpact = changePct > 0 ? 'BAIXA' : 'ALTA';

        return {
          symbol: spec.symbol,
          label: spec.label,
          category: spec.category,
          prioritySpot: spec.prioritySpot,
          price,
          changePct,
          changeAbs,
          prevClose,
          source: 'FALLBACK',
          updatedAt: nowIso,
          wdoImpact,
        };
      }
    })
  );

  const spotPrice = quoteResults.find((q) => q.symbol === 'USDBRL=X')?.price ?? 5.5922;
  const anchorPts = normalizeToB3Points(spotPrice) + 22.5;
  const candles5m = await fetchCandlesForTimeframe(anchorPts, timeframe);

  return { quotes: quoteResults, sigmaDailyPct, candles5m };
}

export function getDailyMacroCalendar(): EconomicEvent[] {
  return [
    {
      id: 'br-focus',
      timeBrt: '08:25',
      country: 'BR',
      title: 'Boletim Focus — Projeções Câmbio, Selic e IPCA',
      impact: 'MEDIO',
      forecast: 'R$ 5,65',
      previous: 'R$ 5,60',
      actual: 'Divulgado',
      isLockoutTrigger: false,
    },
    {
      id: 'br-ptax-1',
      timeBrt: '10:00',
      country: 'BR',
      title: '1ª Prévia PTAX + Janela de Formação VTC (até 10:15)',
      impact: 'MEDIO',
      forecast: '—',
      previous: '5.5872',
      actual: 'Acompanhar',
      isLockoutTrigger: false,
    },
    {
      id: 'us-adp-cpi',
      timeBrt: '10:30',
      country: 'US',
      title: 'US Non-Farm Payroll / CPI / Pedidos de Seguro-Desemprego',
      impact: 'ALTO',
      forecast: '185K',
      previous: '172K',
      actual: 'Aguardando',
      isLockoutTrigger: true,
    },
    {
      id: 'br-ptax-2',
      timeBrt: '11:00',
      country: 'BR',
      title: '2ª Prévia PTAX BCB',
      impact: 'BAIXO',
      forecast: '—',
      previous: '—',
      actual: 'Aguardando',
      isLockoutTrigger: false,
    },
    {
      id: 'us-ism',
      timeBrt: '12:00',
      country: 'US',
      title: 'ISM Services PMI & Encomendas à Indústria',
      impact: 'ALTO',
      forecast: '52.8',
      previous: '52.1',
      actual: 'Aguardando',
      isLockoutTrigger: true,
    },
    {
      id: 'br-ptax-oficial',
      timeBrt: '13:00',
      country: 'BR',
      title: '4ª Prévia & Fechamento PTAX Oficial BCB',
      impact: 'MEDIO',
      forecast: '—',
      previous: '5.5872',
      actual: 'Aguardando',
      isLockoutTrigger: false,
    },
    {
      id: 'us-fomc',
      timeBrt: '16:00',
      country: 'US',
      title: 'Decisão FOMC / Ata Fed & Ajuste Oficial WDO B3',
      impact: 'ALTO',
      forecast: '4.50%',
      previous: '4.50%',
      actual: 'Aguardando',
      isLockoutTrigger: true,
    },
    {
      id: 'br-copom',
      timeBrt: '18:30',
      country: 'BR',
      title: 'Comunicado Copom — Taxa Selic Meta',
      impact: 'ALTO',
      forecast: '14.25%',
      previous: '14.25%',
      actual: 'Aguardando',
      isLockoutTrigger: true,
    },
  ];
}
