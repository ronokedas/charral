import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Volume2, VolumeX } from 'lucide-react';
import type {
  BcbData,
  Candle5m,
  ExtremosOutputs,
  LockoutStatus,
  ParidadeOutputs,
  SigmaBands,
  TechnicalAnalysis,
  Timeframe,
  VtcOutputs,
} from '../types/terminal.ts';

interface WdoChartPanelProps {
  candles: Candle5m[];
  technicals: TechnicalAnalysis;
  sigma: SigmaBands;
  paridade: ParidadeOutputs;
  extremos: ExtremosOutputs;
  vtc: VtcOutputs;
  bcb: BcbData;
  lockout: LockoutStatus;
  currentPrice: number;
  timeframe: Timeframe;
  onChangeTimeframe: (tf: Timeframe) => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onTestVoice: () => void;
}

interface OverlayToggles {
  sigmaBands: boolean;
  extremos: boolean;
  vtcTravas: boolean;
  bollinger: boolean;
  movingAvgs: boolean;
  vwap: boolean;
  fiboDollar: boolean;
}

const TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

export function WdoChartPanel({
  candles,
  technicals,
  sigma,
  paridade,
  extremos,
  vtc,
  bcb,
  lockout,
  currentPrice,
  timeframe,
  onChangeTimeframe,
  voiceEnabled,
  onToggleVoice,
  onTestVoice,
}: WdoChartPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  // Clean defaults on initial load: only key levels (±1σ/±1.5σ, Extremos, Preço Justo)
  const [overlays, setOverlays] = useState<OverlayToggles>({
    sigmaBands: true,
    extremos: true,
    vtcTravas: false,
    bollinger: false,
    movingAvgs: false,
    vwap: false,
    fiboDollar: false,
  });

  const [showMacd, setShowMacd] = useState<boolean>(false);
  const [showStoch, setShowStoch] = useState<boolean>(true);

  const toggleOverlay = (key: keyof OverlayToggles) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    if (chartRef.current) {
      chartRef.current.remove();
      chartRef.current = null;
    }

    const totalHeight = showMacd && showStoch ? 540 : showMacd || showStoch ? 520 : 500;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: totalHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#0E131D' },
        textColor: '#94A3B8',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#171F2E' },
        horzLines: { color: '#171F2E' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#475569', width: 1, style: LineStyle.Dashed },
        horzLine: { color: '#475569', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: '#232B3B',
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: '#232B3B',
        timeVisible: true,
        secondsVisible: false,
      },
    });

    chartRef.current = chart;

    // Pane 0: Main Candlesticks with colored trigger candles
    const triggerMap = new Map<number, 'COMPRA' | 'VENDA'>();
    technicals.triggerCandles.forEach((tc) => triggerMap.set(tc.time, tc.side));

    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: '#10B981',
        downColor: '#EF4444',
        borderVisible: false,
        wickUpColor: '#10B981',
        wickDownColor: '#EF4444',
      },
      0
    );

    candleSeries.setData(
      candles.map((c) => {
        const trig = triggerMap.get(c.time);
        if (trig === 'COMPRA') {
          return {
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            color: '#06B6D4',
            borderColor: '#22D3EE',
            wickColor: '#22D3EE',
          };
        }
        if (trig === 'VENDA') {
          return {
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            color: '#EC4899',
            borderColor: '#F472B6',
            wickColor: '#F472B6',
          };
        }
        return {
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        };
      })
    );

    if (technicals.reversalMarkers.length > 0) {
      createSeriesMarkers(
        candleSeries,
        technicals.reversalMarkers.map((m) => ({
          time: m.time as UTCTimestamp,
          position: m.position,
          color: m.color,
          shape: m.shape,
          text: m.text,
        }))
      );
    }

    const addLevelLine = (
      price: number,
      title: string,
      color: string,
      lineStyle: LineStyle,
      lineWidth: 1 | 2 = 1
    ) => {
      if (!Number.isFinite(price) || price <= 0) return;
      candleSeries.createPriceLine({
        price,
        color,
        lineWidth,
        lineStyle,
        axisLabelVisible: true,
        title,
      });
    };

    // Key Reference: Fair Value always shown
    addLevelLine(paridade.precoJustoParidade, 'Justo Paridade', '#F59E0B', LineStyle.Dashed, 1);

    if (overlays.sigmaBands) {
      addLevelLine(sigma.maximaExtrema15, '+1.5σ Extrema', '#EF4444', LineStyle.Solid, 2);
      addLevelLine(sigma.maximaProvavel10, '+1σ Provável', '#F87171', LineStyle.Dashed, 1);
      addLevelLine(sigma.minimaProvavel10, '-1σ Provável', '#34D399', LineStyle.Dashed, 1);
      addLevelLine(sigma.minimaExtrema15, '-1.5σ Extrema', '#10B981', LineStyle.Solid, 2);
    }

    if (overlays.extremos) {
      addLevelLine(extremos.extremo2Alta, 'Extremo 2 Alta', '#FB7185', LineStyle.Dotted, 1);
      addLevelLine(extremos.extremo1Alta, 'Extremo 1 (Máx D-1)', '#FDA4AF', LineStyle.Dotted, 1);
      addLevelLine(extremos.extremo1Baixa, 'Extremo 1 (Mín D-1)', '#6EE7B7', LineStyle.Dotted, 1);
      addLevelLine(extremos.extremo2Baixa, 'Extremo 2 Baixa', '#34D399', LineStyle.Dotted, 1);
    }

    if (overlays.vtcTravas) {
      addLevelLine(vtc.trava0Alta, 'VTC Trava0 Alta', '#F43F5E', LineStyle.LargeDashed, 1);
      addLevelLine(vtc.trava1Alta, 'VTC Trava1 Alta', '#2DD4BF', LineStyle.LargeDashed, 1);
    }

    if (overlays.fiboDollar && technicals.fibo.active) {
      const f = technicals.fibo;
      addLevelLine(f.level0, 'Fibo 0% Alvo (M1)', '#94A3B8', LineStyle.Dotted, 1);
      addLevelLine(
        f.level20,
        'Fibo 20% (M1)',
        f.triggerZone === '20%' ? '#F59E0B' : '#A78BFA',
        LineStyle.Dashed,
        f.triggerZone === '20%' ? 2 : 1
      );
      addLevelLine(f.level50, 'Fibo 50% (M1)', '#C084FC', LineStyle.Dotted, 1);
      addLevelLine(
        f.level80,
        'Fibo 80% (M1)',
        f.triggerZone === '80%' ? '#F59E0B' : '#A78BFA',
        LineStyle.Dashed,
        f.triggerZone === '80%' ? 2 : 1
      );
      addLevelLine(f.level100, 'Fibo 100% Origem (M1)', '#94A3B8', LineStyle.Dotted, 1);
    }

    if (overlays.bollinger) {
      const bbUpper = chart.addSeries(
        LineSeries,
        { color: 'rgba(56, 189, 248, 0.55)', lineWidth: 1, priceLineVisible: false },
        0
      );
      const bbLower = chart.addSeries(
        LineSeries,
        { color: 'rgba(56, 189, 248, 0.55)', lineWidth: 1, priceLineVisible: false },
        0
      );
      bbUpper.setData(
        technicals.bollingerUpper.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
      );
      bbLower.setData(
        technicals.bollingerLower.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
      );
    }

    if (overlays.movingAvgs) {
      const mm9Series = chart.addSeries(
        LineSeries,
        { color: '#FBBF24', lineWidth: 1, priceLineVisible: false },
        0
      );
      const mm81Series = chart.addSeries(
        LineSeries,
        { color: '#818CF8', lineWidth: 2, priceLineVisible: false },
        0
      );
      mm9Series.setData(technicals.mm9.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      mm81Series.setData(technicals.mm81.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    }

    if (overlays.vwap) {
      const vwapSeries = chart.addSeries(
        LineSeries,
        { color: '#E879F9', lineWidth: 2, priceLineVisible: false },
        0
      );
      vwapSeries.setData(
        technicals.vwapDaily.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
      );
    }

    // Dynamic Sub-Panes (MACD & Stochastic can each be hidden independently)
    let nextPaneIdx = 1;
    let macdPaneIdx: number | null = null;
    let stochPaneIdx: number | null = null;

    if (showMacd) {
      macdPaneIdx = nextPaneIdx++;
      const macdHist = chart.addSeries(
        HistogramSeries,
        { priceLineVisible: false, lastValueVisible: false },
        macdPaneIdx
      );
      const macdLineSeries = chart.addSeries(
        LineSeries,
        { color: '#38BDF8', lineWidth: 1, priceLineVisible: false },
        macdPaneIdx
      );
      const macdSignalSeries = chart.addSeries(
        LineSeries,
        { color: '#F59E0B', lineWidth: 1, priceLineVisible: false },
        macdPaneIdx
      );

      macdHist.setData(
        technicals.macd.map((m) => ({
          time: m.time as UTCTimestamp,
          value: m.histogram,
          color: m.histogram >= 0 ? 'rgba(16, 185, 129, 0.65)' : 'rgba(239, 68, 68, 0.65)',
        }))
      );
      macdLineSeries.setData(
        technicals.macd.map((m) => ({ time: m.time as UTCTimestamp, value: m.macd }))
      );
      macdSignalSeries.setData(
        technicals.macd.map((m) => ({ time: m.time as UTCTimestamp, value: m.signal }))
      );
    }

    if (showStoch) {
      stochPaneIdx = nextPaneIdx++;
      const stochKSeries = chart.addSeries(
        LineSeries,
        { color: '#22D3EE', lineWidth: 1, priceLineVisible: false },
        stochPaneIdx
      );
      const stochDSeries = chart.addSeries(
        LineSeries,
        { color: '#FB7185', lineWidth: 1, priceLineVisible: false },
        stochPaneIdx
      );
      stochKSeries.setData(
        technicals.stochastic.map((s) => ({ time: s.time as UTCTimestamp, value: s.k }))
      );
      stochDSeries.setData(
        technicals.stochastic.map((s) => ({ time: s.time as UTCTimestamp, value: s.d }))
      );
      stochKSeries.createPriceLine({
        price: 80,
        color: 'rgba(239,68,68,0.4)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: '80',
      });
      stochKSeries.createPriceLine({
        price: 20,
        color: 'rgba(16,185,129,0.4)',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: '20',
      });
    }

    const panes = chart.panes();
    if (showMacd && showStoch) {
      if (panes[0]) panes[0].setHeight(330);
      if (macdPaneIdx !== null && panes[macdPaneIdx]) panes[macdPaneIdx].setHeight(105);
      if (stochPaneIdx !== null && panes[stochPaneIdx]) panes[stochPaneIdx].setHeight(105);
    } else if (showMacd || showStoch) {
      if (panes[0]) panes[0].setHeight(395);
      if (panes[1]) panes[1].setHeight(125);
    } else {
      if (panes[0]) panes[0].setHeight(500);
    }

    chart.timeScale().fitContent();

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (chartRef.current && entry.contentRect.width > 0) {
          chartRef.current.applyOptions({ width: entry.contentRect.width });
        }
      }
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, [candles, technicals, sigma, paridade, extremos, vtc, overlays, showMacd, showStoch]);

  const toggleItems: Array<{ key: keyof OverlayToggles; label: string }> = [
    { key: 'sigmaBands', label: 'Níveis ±1σ / ±1.5σ' },
    { key: 'extremos', label: 'Extremos WDO' },
    { key: 'vtcTravas', label: 'Travas VTC' },
    { key: 'bollinger', label: 'Bollinger (20,2)' },
    { key: 'movingAvgs', label: 'MM 9 / MM 81' },
    { key: 'vwap', label: 'VWAP Diária' },
    { key: 'fiboDollar', label: 'Fibo M1 20/50/80' },
  ];

  const rev = technicals.reversal;

  return (
    <div className="bg-[#121721] border border-[#232B3B] rounded-lg overflow-hidden">
      {/* Row 1: Timeframe Selector + Sub-Pane Hiders + Voice Controls */}
      <div className="px-4 py-2.5 border-b border-[#232B3B] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 rounded bg-[#0E131D] border border-[#232B3B]">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onChangeTimeframe(tf)}
                className={`px-2 py-1 text-xs font-mono font-semibold rounded transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <span className="text-xs font-mono tabular-nums text-amber-300 font-semibold">
            WDO: {currentPrice.toFixed(1)} pts
          </span>
          <span className="text-xs text-slate-400">
            Vol 20d: <span className="font-mono text-slate-200">{sigma.sigmaDailyPct.toFixed(2)}%</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMacd((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
              showMacd
                ? 'bg-[#1E2738] border-sky-500/50 text-sky-300'
                : 'bg-[#0E131D] border-[#232B3B] text-slate-500 hover:text-slate-300'
            }`}
          >
            {showMacd ? 'Ocultar MACD' : 'Mostrar MACD'}
          </button>

          <button
            type="button"
            onClick={() => setShowStoch((v) => !v)}
            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
              showStoch
                ? 'bg-[#1E2738] border-cyan-500/50 text-cyan-300'
                : 'bg-[#0E131D] border-[#232B3B] text-slate-500 hover:text-slate-300'
            }`}
          >
            {showStoch ? 'Ocultar Estocástico' : 'Mostrar Estocástico'}
          </button>

          <button
            type="button"
            onClick={onToggleVoice}
            className={`px-2.5 py-1 text-xs font-medium rounded border flex items-center gap-1.5 transition-colors cursor-pointer ${
              voiceEnabled
                ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-300'
                : 'bg-[#0E131D] border-[#232B3B] text-slate-400 hover:text-slate-200'
            }`}
          >
            {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceEnabled ? 'Voz Ativa' : 'Voz Muda'}</span>
          </button>

          <button
            type="button"
            onClick={onTestVoice}
            className="px-2.5 py-1 text-xs font-medium rounded border border-[#2D384D] bg-[#0E131D] text-slate-300 hover:text-amber-300 transition-colors cursor-pointer"
          >
            Testar Voz
          </button>
        </div>
      </div>

      {/* Row 2: Clean Overlay Toggles */}
      <div className="px-4 py-2 border-b border-[#232B3B] bg-[#0E131D]/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-400 mr-1">Marcações:</span>
          {toggleItems.map((item) => {
            const active = overlays[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleOverlay(item.key)}
                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-800 border-amber-500/50 text-amber-300'
                    : 'bg-[#0B0E14] border-[#232B3B] text-slate-500 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-[11px]">
          <span className="text-cyan-300 font-medium">Vela Ciano = Gatilho Compra</span>
          <span className="text-slate-600">·</span>
          <span className="text-pink-400 font-medium">Vela Magenta = Gatilho Venda</span>
        </div>
      </div>

      {/* Row 3: Trigger Confluence & Action Plan Strip */}
      <div
        className={`px-4 py-2.5 border-b border-[#232B3B] flex flex-wrap items-center justify-between gap-3 text-xs ${
          rev.blockedByCalendar
            ? 'bg-red-950/40 text-red-200'
            : rev.active
              ? rev.type === 'REVERSAO_TOPO'
                ? 'bg-pink-950/35 text-pink-200'
                : 'bg-cyan-950/35 text-cyan-100'
              : 'bg-[#0E131D] text-slate-300'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold uppercase tracking-wide">
            {rev.blockedByCalendar
              ? 'Gatilho Suspenso (Notícia ±15m)'
              : rev.active
                ? rev.type === 'REVERSAO_TOPO'
                  ? 'VENDA AGORA · GATILHO CONFIRMADO'
                  : 'COMPRA AGORA · GATILHO CONFIRMADO'
                : 'Aguardando Gatilho nas Marcações'}
          </span>
          <span className="text-slate-500">·</span>
          <span>{rev.entryPlan.summary}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-400">
          <span className={rev.bandHit ? 'text-amber-300' : ''}>
            Marcação: {rev.bandHit ? 'Em Zona' : 'Distante'}
          </span>
          <span>/</span>
          <span className={rev.volumeConfirmed ? 'text-emerald-300 font-semibold' : ''}>
            Volume: {rev.volumeRatio.toFixed(2)}x
          </span>
          <span>/</span>
          <span className={rev.macdMomentumLoss ? 'text-sky-300' : ''}>
            MACD: {rev.macdMomentumLoss ? 'Exaustão' : 'Normal'}
          </span>
          <span>/</span>
          <span className={rev.stochDivergence ? 'text-cyan-300' : ''}>
            Estoc: {rev.stochDivergence ? 'Virando' : 'Neutro'}
          </span>
        </div>
      </div>

      {/* Lightweight Charts Container */}
      <div className="relative w-full bg-[#0E131D]">
        {lockout.active && (
          <div className="px-4 py-1.5 bg-red-900/30 border-b border-red-800/60 text-xs text-red-200">
            Marcadores de compra/venda e alerta de voz bloqueados durante janela de alto impacto (±15 min).
          </div>
        )}
        <div ref={containerRef} className="w-full" style={{ minHeight: 500 }} />
      </div>

      {/* Bottom Strip: Hourly PTAX Previews + Fibo + Anchored VWAPs */}
      <div className="grid grid-cols-1 xl:grid-cols-3 divide-y xl:divide-y-0 xl:divide-x divide-[#232B3B] border-t border-[#232B3B]">
        <div className="p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-slate-200">Prévias PTAX à Vista (BCB)</h3>
            <span className="text-[11px] text-slate-400 font-mono">
              D-1: {bcb.ptaxVendaD1.toFixed(4)}
            </span>
          </div>
          <div className="space-y-1.5">
            {bcb.ptaxPrevias.map((row) => (
              <div
                key={row.hora}
                className="flex items-center justify-between text-xs font-mono tabular-nums py-1 border-b border-[#1A202E] last:border-b-0"
              >
                <span className="text-slate-300 font-medium">{row.hora}</span>
                {row.valor !== null ? (
                  <div className="flex items-center gap-3">
                    <span className="text-emerald-400">Mín {row.minBand?.toFixed(1)}</span>
                    <span className="text-amber-300 font-semibold">{row.valor.toFixed(1)}</span>
                    <span className="text-red-400">Máx {row.maxBand?.toFixed(1)}</span>
                  </div>
                ) : (
                  <span className="text-slate-500">Aguardando janela</span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="p-3.5">
          <div className="flex items-center justify-between mb-2 gap-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Fibo Dólar M1 (Perna {technicals.fibo.legPoints.toFixed(1)} pts)
            </h3>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              {technicals.fibo.active
                ? `${technicals.fibo.direction === 'UP' ? 'Alta' : 'Baixa'}${timeframe !== 'M1' ? ` · Projetada no ${timeframe}` : ''}`
                : 'Aguardando 10 pts'}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-center font-mono tabular-nums">
            {[
              { lbl: '0%', val: technicals.fibo.level0 },
              { lbl: '20%', val: technicals.fibo.level20, highlight: technicals.fibo.triggerZone === '20%' },
              { lbl: '50%', val: technicals.fibo.level50 },
              { lbl: '80%', val: technicals.fibo.level80, highlight: technicals.fibo.triggerZone === '80%' },
              { lbl: '100%', val: technicals.fibo.level100 },
            ].map((lv) => (
              <div
                key={lv.lbl}
                className={`p-1.5 rounded border ${
                  lv.highlight
                    ? 'bg-amber-950/40 border-amber-500/70 text-amber-200'
                    : 'bg-[#0E131D] border-[#232B3B] text-slate-300'
                }`}
              >
                <div className="text-[10px] text-slate-400">{lv.lbl}</div>
                <div className="text-xs font-semibold">{lv.val.toFixed(1)}</div>
              </div>
            ))}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              Estrutura M1:{' '}
              <strong
                className={
                  technicals.fibo.triggerZone !== 'NONE'
                    ? 'text-amber-300'
                    : technicals.fibo.recalcCount > 0
                      ? 'text-cyan-300'
                      : 'text-slate-200'
                }
              >
                {technicals.fibo.structureEvent === 'AGUARDANDO'
                  ? 'Aguardando 10 pts'
                  : technicals.fibo.structureEvent === 'INICIAL_DIA'
                    ? 'Travada (Dia)'
                    : `${technicals.fibo.structureEvent} #${technicals.fibo.recalcCount}`}
              </strong>
              {technicals.fibo.touchedZone !== 'NONE' && (
                <span> · Toque {technicals.fibo.touchedZone}</span>
              )}
            </span>
            <span>D-1 VWAP: {technicals.vwapD1.toFixed(1)}</span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400 leading-snug">
            {technicals.fibo.statusReason}
          </p>
        </div>

        <div className="p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-slate-200">VWAPs Ancoradas (PTAX & Ajuste)</h3>
            <span className="text-[11px] text-slate-400 font-mono">D-2: {technicals.vwapD2.toFixed(1)}</span>
          </div>
          <div className="space-y-1.5">
            {technicals.anchoredVwaps.map((vw) => (
              <div
                key={vw.label}
                className="flex items-center justify-between text-xs font-mono tabular-nums py-1 border-b border-[#1A202E] last:border-b-0"
              >
                <span className="text-slate-300">{vw.label}</span>
                <span className="text-fuchsia-300 font-semibold">{vw.price.toFixed(1)} pts</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
