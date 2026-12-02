import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Compass, Radio, RefreshCw } from 'lucide-react';
import type {
  DiCurveNode,
  ExtremosInputs,
  ParidadeInputs,
  TerminalStatePayload,
  Timeframe,
  VtcInputs,
} from './types/terminal.ts';
import { speakTradeAlert } from './lib/voiceAlert.ts';
import { WdoChartPanel } from './components/WdoChartPanel.tsx';
import { QuantSidebar } from './components/QuantSidebar.tsx';
import { CalendarTab } from './components/CalendarTab.tsx';
import { MatrixAndDockerTab } from './components/MatrixAndDockerTab.tsx';
import { B3BridgeModal } from './components/B3BridgeModal.tsx';

type MainTab = 'painel' | 'agenda' | 'matriz';

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('painel');
  const [timeframe, setTimeframe] = useState<Timeframe>('M1');
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(true);
  const [state, setState] = useState<TerminalStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [bridgeOpen, setBridgeOpen] = useState(false);
  const [quickFrp0, setQuickFrp0] = useState<string>('22.5');
  const lastSpokenKeyRef = useRef<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const fetchState = useCallback(
    async (forceRefresh = false, targetTf: Timeframe = timeframe) => {
      if (forceRefresh) setRefreshing(true);
      try {
        const params = new URLSearchParams({ tf: targetTf });
        if (forceRefresh) params.set('refresh', '1');
        const res = await fetch(`/api/terminal-state?${params.toString()}`);
        if (!res.ok) throw new Error('Falha ao carregar dados do terminal.');
        const data = (await res.json()) as TerminalStatePayload;
        setState(data);
        setQuickFrp0(String(data.paridadeInputs.frp0Casado));
        setError(null);
      } catch {
        setError('Não foi possível conectar ao servidor do terminal.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [timeframe]
  );

  const isBridgeLive = state?.b3Bridge.wdoLast !== null && state?.b3Bridge.wdoLast !== undefined;

  useEffect(() => {
    void fetchState(false, timeframe);
  }, [fetchState, timeframe]);

  useEffect(() => {
    const intervalMs = isBridgeLive ? 2_000 : 30_000;
    const id = setInterval(() => {
      void fetchState(false, timeframe);
    }, intervalMs);
    return () => clearInterval(id);
  }, [fetchState, timeframe, isBridgeLive]);

  useEffect(() => {
    if (!state || !voiceEnabled || state.lockout.active) return;
    const rev = state.technicals.reversal;
    if (!rev.active || rev.type === 'AGUARDANDO' || !rev.time) return;

    const triggerKey = `${rev.time}-${rev.type}-${state.timeframe}`;
    if (lastSpokenKeyRef.current === triggerKey) return;
    lastSpokenKeyRef.current = triggerKey;

    const side = rev.type === 'REVERSAO_FUNDO' ? 'COMPRA' : 'VENDA';
    speakTradeAlert(side, rev.price);
    notify(
      side === 'COMPRA'
        ? `Alerta de Voz: Compra agora em ${rev.price?.toFixed(1) ?? ''} pts.`
        : `Alerta de Voz: Venda agora em ${rev.price?.toFixed(1) ?? ''} pts.`
    );
  }, [state, voiceEnabled, notify]);

  const handleChangeTimeframe = (nextTf: Timeframe) => {
    setTimeframe(nextTf);
    void fetchState(false, nextTf);
  };

  const handleToggleVoice = () => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      notify(next ? 'Alerta de voz ativado (Compra/Venda agora).' : 'Alerta de voz silenciado.');
      return next;
    });
  };

  const handleTestVoice = () => {
    const refPrice =
      state?.b3Bridge.wdoLast ??
      state?.candles[state.candles.length - 1]?.close ??
      state?.paridade.precoJustoParidade ??
      5590;
    speakTradeAlert('COMPRA', refPrice);
    notify('Teste de voz executado ("Compra agora").');
  };

  const handleSaveParams = async (patch: {
    paridadeInputs?: ParidadeInputs;
    extremosInputs?: ExtremosInputs;
    vtcInputs?: VtcInputs;
    diCurve?: DiCurveNode[];
    testLockoutOverride?: boolean;
  }) => {
    const res = await fetch('/api/params', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      notify('Erro ao salvar parâmetros no motor quantitativo.');
      return;
    }
    const updated = (await res.json()) as TerminalStatePayload;
    setState(updated);
    setQuickFrp0(String(updated.paridadeInputs.frp0Casado));
  };

  const handleQuickFrp0Apply = async () => {
    if (!state) return;
    const val = Number(quickFrp0);
    if (!Number.isFinite(val)) return;
    await handleSaveParams({
      paridadeInputs: {
        ...state.paridadeInputs,
        frp0Casado: val,
      },
    });
    notify(`Casado FRP0 (08h30) atualizado para ${val.toFixed(1)} pts.`);
  };

  const currentPrice =
    state?.b3Bridge.wdoLast ??
    state?.candles[state.candles.length - 1]?.close ??
    state?.paridade.precoJustoParidade ??
    5590;

  const entryPlan = state?.technicals.reversal.entryPlan;

  const dailySteps = [
    {
      step: '1. Clima Global (07h45)',
      desc: 'Europa verde (+) tende a derrubar o WDO. USD/MXN verde (+) tende a subir o WDO.',
      done: state ? state.routines[0]?.completed : false,
    },
    {
      step: '2. Calibrar FRP0 (08h55)',
      desc: 'Digite o Casado FRP0 acima para alinhar o Preço Justo da B3 antes da abertura.',
      done: state ? state.routines[1]?.completed : false,
    },
    {
      step: '3. Paciência na Marcação',
      desc: 'Não opere no meio do caminho. Aguarde tocar +1σ/+1.5σ (topo) ou -1σ/-1.5σ (fundo).',
      done: Boolean(state?.technicals.reversal.bandHit),
    },
    {
      step: '4. Gatilho + SuperDOM',
      desc: 'Entre só quando acender Vela Ciano (Compra) ou Magenta (Venda) com Volume/SuperDOM.',
      done: Boolean(state?.technicals.reversal.active),
    },
  ];

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Top Bar Contract: Single row, 3 zones (Wordmark | 3 Nav Tabs | 1 Primary CTA) */}
      <header className="border-b border-[#232B3B] bg-[#0E131D] px-4 lg:px-6 h-14 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('painel');
          }}
          className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
        >
          WDO Quant Terminal
        </a>

        <nav className="flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('painel')}
            className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'painel'
                ? 'border-amber-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Painel Ao Vivo
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('agenda')}
            className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'agenda'
                ? 'border-amber-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Roteiro & Agenda
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('matriz')}
            className={`text-sm font-medium pb-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'matriz'
                ? 'border-amber-400 text-slate-100'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Matriz & Docker
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchState(true, timeframe)}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Atualizando...' : 'Atualizar Dados'}</span>
          </button>
        </div>
      </header>

      {/* Global Ticker Tape (Positive = Green, Negative = Red) */}
      {state && (
        <div className="border-b border-[#232B3B] bg-[#0B0E14] px-4 lg:px-6 py-2 overflow-x-auto">
          <div className="flex items-center gap-5 min-w-max">
            {state.quotes.map((q) => (
              <div
                key={q.symbol}
                className={`flex items-center gap-2 text-xs font-mono tabular-nums ${
                  q.prioritySpot ? 'pr-3 border-r border-[#232B3B]' : ''
                }`}
              >
                <span className={q.prioritySpot ? 'text-amber-300 font-semibold' : 'text-slate-400'}>
                  {q.label}
                </span>
                <span className="text-slate-100 font-medium">{q.price}</span>
                <span className={q.changePct >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                  {q.changePct >= 0 ? '+' : ''}
                  {q.changePct.toFixed(2)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Workspace Sub-Toolbar (Metadata + Quick FRP0 + B3 Bridge Trigger) */}
      {state && (
        <div className="border-b border-[#1A202E] bg-[#0E131D]/60 px-4 lg:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-400">
            <span className="font-mono text-slate-200">{state.brtClock}</span>
            <span aria-hidden="true">·</span>
            <span>
              PTAX D-1: <strong className="font-mono text-slate-200">{state.bcb.ptaxVendaD1.toFixed(4)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Selic: <strong className="font-mono text-slate-200">{state.bcb.selicMeta.toFixed(2)}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              CDI: <strong className="font-mono text-slate-200">{state.bcb.cdiDiario.toFixed(2)}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              IPCA: <strong className="font-mono text-slate-200">{state.bcb.ipcaMensal.toFixed(2)}%</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-[#0B0E14] border border-[#232B3B] rounded px-2 py-1">
              <span className="text-slate-400">FRP0 08h30:</span>
              <input
                type="number"
                step="0.5"
                value={quickFrp0}
                onChange={(e) => setQuickFrp0(e.target.value)}
                className="w-16 bg-transparent font-mono text-amber-300 focus:outline-none text-right"
              />
              <button
                type="button"
                onClick={() => void handleQuickFrp0Apply()}
                className="px-2 py-0.5 rounded bg-[#1E2738] text-slate-200 hover:text-amber-300 transition-colors cursor-pointer"
              >
                Aplicar
              </button>
            </div>

            <button
              type="button"
              onClick={() => setBridgeOpen(true)}
              className="px-3 py-1.5 rounded border border-[#2A3448] bg-[#121721] hover:bg-[#1A2232] text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Radio className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {state.b3Bridge.wdoLast !== null
                  ? `Bridge B3: ${state.b3Bridge.wdoLast.toFixed(1)}`
                  : 'Ponte B3 (MT5 / RTD)'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 px-4 lg:px-6 py-5 max-w-[1600px] w-full mx-auto space-y-4">
        {loading && (
          <div className="space-y-4">
            <div className="h-24 rounded-lg bg-[#121721] border border-[#232B3B]" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 h-[540px] rounded-lg bg-[#121721] border border-[#232B3B]" />
              <div className="lg:col-span-4 h-[540px] rounded-lg bg-[#121721] border border-[#232B3B]" />
            </div>
          </div>
        )}

        {error && !loading && (
          <div className="bg-red-950/40 border border-red-700/60 rounded-lg p-6 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-red-200">Erro de Conexão com o Terminal</h2>
              <p className="text-xs text-red-100/80 mt-1">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchState(true, timeframe)}
              className="px-4 py-2 rounded bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
            >
              Tentar Novamente
            </button>
          </div>
        )}

        {state && !loading && (
          <>
            {/* Tab 1: Painel Ao Vivo & Gráfico */}
            {activeTab === 'painel' && (
              <div className="space-y-4">
                {/* Automatic Red Lockout Banner if High Impact event within ±15 min */}
                {state.lockout.active && (
                  <div className="bg-red-950/60 border border-red-600/80 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
                      <div className="text-xs">
                        <span className="font-bold text-red-200 uppercase tracking-wide">
                          BLOQUEIO DE REVERSÃO ATIVO (±15 MIN)
                        </span>
                        <span className="text-red-100/90 ml-2">{state.lockout.reason}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('agenda')}
                      className="text-xs font-medium text-red-200 underline hover:text-white cursor-pointer"
                    >
                      Ver Agenda BRT
                    </button>
                  </div>
                )}

                {/* Automated Macro Diagnostic + Intuitive Green/Red Assets + Simple Entry Action Plan */}
                <section className="bg-[#121721] border border-[#232B3B] rounded-lg p-4">
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-center">
                    <div className="xl:col-span-5 flex flex-wrap sm:flex-nowrap items-center gap-4">
                      <div
                        className={`px-4 py-3 rounded-md border text-center min-w-[180px] shrink-0 ${
                          state.diagnostic.vies === 'VIÉS DE ALTA'
                            ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300'
                            : state.diagnostic.vies === 'VIÉS DE BAIXA'
                              ? 'bg-red-950/40 border-red-500/50 text-red-300'
                              : 'bg-amber-950/40 border-amber-500/50 text-amber-300'
                        }`}
                      >
                        <div className="text-[11px] uppercase tracking-wider opacity-80">
                          Leitura Direcional WDO
                        </div>
                        <div className="text-base font-bold mt-0.5">{state.diagnostic.vies}</div>
                        <div className="text-xs font-mono tabular-nums mt-1">
                          Score: {state.diagnostic.score > 0 ? '+' : ''}
                          {state.diagnostic.score} / 100
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs font-mono tabular-nums">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-slate-400">Europa:</span>
                          <span
                            className={
                              state.diagnostic.europaDeltaPct >= 0
                                ? 'text-emerald-400 font-semibold'
                                : 'text-red-400 font-semibold'
                            }
                          >
                            {state.diagnostic.europaDeltaPct >= 0 ? '+' : ''}
                            {state.diagnostic.europaDeltaPct.toFixed(2)}%
                          </span>
                          <span className="font-sans text-[11px] text-slate-400">
                            {state.diagnostic.europaDeltaPct >= 0
                              ? '→ Pressiona Dólar p/ Baixo'
                              : '→ Pressiona Dólar p/ Cima'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-slate-400">USD/MXN:</span>
                          <span
                            className={
                              state.diagnostic.usdMxnDeltaPct >= 0
                                ? 'text-emerald-400 font-semibold'
                                : 'text-red-400 font-semibold'
                            }
                          >
                            {state.diagnostic.usdMxnDeltaPct >= 0 ? '+' : ''}
                            {state.diagnostic.usdMxnDeltaPct.toFixed(2)}%
                          </span>
                          <span className="font-sans text-[11px] text-slate-400">
                            {state.diagnostic.usdMxnDeltaPct >= 0
                              ? '→ Pressiona Dólar p/ Cima'
                              : '→ Pressiona Dólar p/ Baixo'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">Justo B3 (FRP0): </span>
                          <span className="text-amber-300 font-semibold">
                            {state.paridade.precoJustoFrp0.toFixed(1)} pts
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="xl:col-span-7 space-y-2.5">
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {state.diagnostic.panoramaResumo}
                      </p>

                      {entryPlan && (
                        <div
                          className={`px-3 py-2 rounded border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            entryPlan.action === 'COMPRA'
                              ? 'bg-cyan-950/35 border-cyan-500/50 text-cyan-100'
                              : entryPlan.action === 'VENDA'
                                ? 'bg-pink-950/35 border-pink-500/50 text-pink-100'
                                : 'bg-[#0E131D] border-[#232B3B] text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>
                              <strong className="uppercase">Plano do Momento:</strong>{' '}
                              {entryPlan.summary}
                            </span>
                          </div>
                          {entryPlan.entryPrice !== null && (
                            <span className="font-mono text-[11px] text-amber-300 font-semibold">
                              Entrada {entryPlan.entryPrice.toFixed(1)} · Alvo{' '}
                              {entryPlan.targetRef?.toFixed(1)} · Stop{' '}
                              {entryPlan.stopRef?.toFixed(1)}
                            </span>
                          )}
                        </div>
                      )}

                      {state.diagnostic.alertas.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {state.diagnostic.alertas.map((al) => (
                            <div
                              key={al.id}
                              className={`px-3 py-1.5 rounded border text-xs ${
                                al.severity === 'ALTA'
                                  ? 'bg-red-950/30 border-red-700/50 text-red-200'
                                  : al.severity === 'ATENCAO'
                                    ? 'bg-amber-950/30 border-amber-700/50 text-amber-200'
                                    : 'bg-emerald-950/30 border-emerald-700/50 text-emerald-200'
                              }`}
                            >
                              <strong className="font-semibold">{al.titulo}:</strong>{' '}
                              <span className="opacity-90">{al.descricao}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </section>

                {/* Beginner-Friendly 4-Step Daily Assistant ("Modo Dia a Dia") */}
                <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {dailySteps.map((item) => (
                    <div
                      key={item.step}
                      className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 ${
                        item.done
                          ? 'bg-[#121A26] border-emerald-500/35'
                          : 'bg-[#121721] border-[#232B3B]'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          item.done ? 'text-emerald-400' : 'text-slate-600'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-100">{item.step}</div>
                        <p className="text-[11px] text-slate-400 leading-snug mt-0.5">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </section>

                {/* Main Split: Multi-Timeframe Chart + SuperDOM & Institutional Quant Sidebar */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  <div className="lg:col-span-8 xl:col-span-9">
                    <WdoChartPanel
                      candles={state.candles}
                      technicals={state.technicals}
                      sigma={state.sigma}
                      paridade={state.paridade}
                      extremos={state.extremos}
                      vtc={state.vtc}
                      bcb={state.bcb}
                      lockout={state.lockout}
                      currentPrice={currentPrice}
                      timeframe={timeframe}
                      candlesTimeframe={state.timeframe}
                      onChangeTimeframe={handleChangeTimeframe}
                      voiceEnabled={voiceEnabled}
                      onToggleVoice={handleToggleVoice}
                      onTestVoice={handleTestVoice}
                    />
                  </div>
                  <div className="lg:col-span-4 xl:col-span-3">
                    <QuantSidebar
                      levels={state.levels}
                      sigma={state.sigma}
                      superDom={state.technicals.superDom}
                      paridadeInputs={state.paridadeInputs}
                      paridade={state.paridade}
                      extremosInputs={state.extremosInputs}
                      extremos={state.extremos}
                      vtcInputs={state.vtcInputs}
                      vtc={state.vtc}
                      diCurve={state.diCurve}
                      diWeighted={state.diWeighted}
                      onSaveParams={handleSaveParams}
                      onNotify={notify}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Roteiro Macro & Agenda */}
            {activeTab === 'agenda' && (
              <CalendarTab
                calendar={state.calendar}
                lockout={state.lockout}
                routines={state.routines}
                brtClock={state.brtClock}
                testLockoutOverride={state.testLockoutOverride}
                onToggleTestLockout={async (val) => {
                  await handleSaveParams({ testLockoutOverride: val });
                  notify(
                    val
                      ? 'Simulação de Bloqueio ±15m ativada.'
                      : 'Simulação de Bloqueio desativada.'
                  );
                }}
              />
            )}

            {/* Tab 3: Matriz de Leitura & Volatilidade + Docker/FastAPI Explorer */}
            {activeTab === 'matriz' && (
              <MatrixAndDockerTab
                quotes={state.quotes}
                sigma={state.sigma}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* B3 Bridge Modal */}
      {state && (
        <B3BridgeModal
          open={bridgeOpen}
          bridge={state.b3Bridge}
          defaultWdo={currentPrice}
          onClose={() => setBridgeOpen(false)}
          onTickSent={() => fetchState(false, timeframe)}
          onNotify={notify}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 bg-[#161D2B] border border-amber-500/50 text-slate-100 text-xs px-4 py-2.5 rounded-md shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
