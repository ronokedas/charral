import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type {
  DiCurveNode,
  DiWeightedOutputs,
  ExtremosInputs,
  ExtremosOutputs,
  ParidadeInputs,
  ParidadeOutputs,
  PriceLevelItem,
  SigmaBands,
  SuperDomSnapshot,
  VtcInputs,
  VtcOutputs,
} from '../types/terminal.ts';

interface QuantSidebarProps {
  levels: PriceLevelItem[];
  sigma: SigmaBands;
  superDom: SuperDomSnapshot;
  paridadeInputs: ParidadeInputs;
  paridade: ParidadeOutputs;
  extremosInputs: ExtremosInputs;
  extremos: ExtremosOutputs;
  vtcInputs: VtcInputs;
  vtc: VtcOutputs;
  diCurve: DiCurveNode[];
  diWeighted: DiWeightedOutputs;
  onSaveParams: (patch: {
    paridadeInputs?: ParidadeInputs;
    extremosInputs?: ExtremosInputs;
    vtcInputs?: VtcInputs;
    diCurve?: DiCurveNode[];
  }) => Promise<void>;
  onNotify: (msg: string) => void;
}

type SideSubTab = 'superdom' | 'niveis' | 'paridade' | 'extremos_vtc' | 'curva_di';

export function QuantSidebar({
  levels,
  sigma,
  superDom,
  paridadeInputs,
  paridade,
  extremosInputs,
  extremos,
  vtcInputs,
  vtc,
  diCurve,
  diWeighted,
  onSaveParams,
  onNotify,
}: QuantSidebarProps) {
  const [subTab, setSubTab] = useState<SideSubTab>('superdom');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [pForm, setPForm] = useState<ParidadeInputs>(paridadeInputs);
  const [eForm, setEForm] = useState<ExtremosInputs>(extremosInputs);
  const [vForm, setVForm] = useState<VtcInputs>(vtcInputs);
  const [diForm, setDiForm] = useState<DiCurveNode[]>(diCurve);

  const handleCopyPrice = async (id: string, price: number, label: string) => {
    const text = price.toFixed(1);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onNotify(`Preço ${text} (${label}) copiado.`);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      onNotify(`Valor: ${text}`);
    }
  };

  const handleApplyParidade = async () => {
    setSaving(true);
    try {
      await onSaveParams({ paridadeInputs: pForm });
      onNotify('Paridade PTAX e Casado FRP0 recalculados.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyExtremosVtc = async () => {
    setSaving(true);
    try {
      await onSaveParams({ extremosInputs: eForm, vtcInputs: vForm });
      onNotify('Extremos WDO e Travas VTC atualizados.');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyDiCurve = async () => {
    setSaving(true);
    try {
      await onSaveParams({ diCurve: diForm });
      onNotify('Curva DI ponderada atualizada.');
    } finally {
      setSaving(false);
    }
  };

  const subTabs: Array<{ id: SideSubTab; label: string }> = [
    { id: 'superdom', label: 'SuperDOM' },
    { id: 'niveis', label: 'Níveis' },
    { id: 'paridade', label: 'Paridade' },
    { id: 'extremos_vtc', label: 'VTC/Ext' },
    { id: 'curva_di', label: 'Curva DI' },
  ];

  const maxVap = Math.max(...superDom.rows.map((r) => r.vapVolume), 1);

  return (
    <aside className="bg-[#121721] border border-[#232B3B] rounded-lg flex flex-col overflow-hidden">
      {/* Segmented Navigation */}
      <div className="p-1.5 border-b border-[#232B3B] bg-[#0E131D] grid grid-cols-5 gap-1">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-1.5 py-1.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
              subTab === t.id
                ? 'bg-[#1E2738] text-amber-300 border border-amber-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* SubTab 0: SuperDOM & Volume at Price (VAP) */}
      {subTab === 'superdom' && (
        <div className="flex-1 flex flex-col">
          <div className="px-3.5 py-2.5 border-b border-[#232B3B] space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-100">SuperDOM & Volume no Preço</span>
              <span className="font-mono text-[11px] text-amber-300">
                Vol: {superDom.volumeRatio20.toFixed(2)}x
              </span>
            </div>
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>
                {superDom.mode === 'LIVE_RTD'
                  ? 'Fonte: Ponte MT5 / RTD Ao Vivo'
                  : 'Perfil estimado por candles (conecte RTD p/ book B3)'}
              </span>
            </div>
            <div
              className={`px-2.5 py-1.5 rounded border text-[11px] font-medium ${
                superDom.absorptionSignal === 'ABSORCAO_VENDA'
                  ? 'bg-pink-950/35 border-pink-500/40 text-pink-200'
                  : superDom.absorptionSignal === 'ABSORCAO_COMPRA'
                    ? 'bg-cyan-950/35 border-cyan-500/40 text-cyan-200'
                    : 'bg-[#0E131D] border-[#232B3B] text-slate-300'
              }`}
            >
              {superDom.summary}
            </div>
          </div>

          <div className="grid grid-cols-12 px-3 py-1.5 bg-[#0E131D] border-b border-[#232B3B] text-[10px] font-medium text-slate-400">
            <span className="col-span-3 text-right pr-2">Compra</span>
            <span className="col-span-4 text-center">Preço / Marcação</span>
            <span className="col-span-2 text-left pl-1">Venda</span>
            <span className="col-span-3 text-right">Vol / Delta</span>
          </div>

          <div className="divide-y divide-[#1A202E] max-h-[540px] overflow-y-auto font-mono tabular-nums text-[11px]">
            {superDom.rows.map((row) => {
              const vapPct = Math.min(100, Math.round((row.vapVolume / maxVap) * 100));
              return (
                <button
                  key={row.price}
                  type="button"
                  onClick={() =>
                    void handleCopyPrice(
                      `dom-${row.price}`,
                      row.price,
                      row.markerLabel ?? 'SuperDOM'
                    )
                  }
                  className={`w-full grid grid-cols-12 items-center px-3 py-1.5 text-left hover:bg-[#192233] transition-colors cursor-pointer ${
                    row.isLastPrice ? 'bg-amber-500/15' : ''
                  }`}
                >
                  <span className="col-span-3 text-right pr-2 text-emerald-400 font-semibold">
                    {row.bidQty > 0 ? row.bidQty : '—'}
                  </span>

                  <div className="col-span-4 text-center leading-tight">
                    <div
                      className={`font-semibold ${
                        row.isLastPrice
                          ? 'text-amber-300'
                          : row.markerTone === 'resistance'
                            ? 'text-red-300'
                            : row.markerTone === 'support'
                              ? 'text-emerald-300'
                              : 'text-slate-200'
                      }`}
                    >
                      {row.price.toFixed(1)}
                    </div>
                    {row.markerLabel && (
                      <div className="text-[9px] font-sans text-amber-300 truncate">
                        {row.markerLabel}
                      </div>
                    )}
                  </div>

                  <span className="col-span-2 text-left pl-1 text-red-400 font-semibold">
                    {row.askQty > 0 ? row.askQty : '—'}
                  </span>

                  <div className="col-span-3 flex flex-col items-end gap-0.5">
                    <div className="w-full h-1.5 bg-[#0B0E14] rounded overflow-hidden">
                      <div
                        className={`h-full ${
                          row.deltaVolume >= 0 ? 'bg-emerald-500/80' : 'bg-red-500/80'
                        }`}
                        style={{ width: `${vapPct}%` }}
                      />
                    </div>
                    <span
                      className={`text-[9px] ${
                        row.deltaVolume >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {row.deltaVolume >= 0 ? '+' : ''}
                      {row.deltaVolume}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* SubTab 1: Exact Levels Ladder with Copy Price */}
      {subTab === 'niveis' && (
        <div className="flex-1 flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#232B3B] flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200">Grade Institucional de Pontos</span>
            <span className="font-mono text-slate-400">Equilíbrio {sigma.equilibrio.toFixed(1)}</span>
          </div>

          <div className="divide-y divide-[#1A202E] max-h-[600px] overflow-y-auto">
            {levels.map((lv) => {
              const toneColor =
                lv.tone === 'resistance'
                  ? 'text-red-400'
                  : lv.tone === 'support'
                    ? 'text-emerald-400'
                    : lv.tone === 'fair'
                      ? 'text-amber-300'
                      : 'text-sky-300';

              const isCopied = copiedId === lv.id;
              return (
                <div
                  key={lv.id}
                  className="px-3.5 py-2 hover:bg-[#161D2B] transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-200 truncate">{lv.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{lv.description}</div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`font-mono tabular-nums text-xs font-semibold ${toneColor}`}>
                      {lv.price.toFixed(1)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyPrice(lv.id, lv.price, lv.label)}
                      title="Copiar Preço"
                      className="px-2 py-1 text-[11px] font-medium rounded border border-[#2A3448] bg-[#0E131D] hover:bg-[#1E2738] text-slate-300 flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      {isCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{isCopied ? 'Copiado' : 'Copiar'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SubTab 2: Paridade PTAX & Casado FRP0 */}
      {subTab === 'paridade' && (
        <div className="p-4 space-y-3 text-xs overflow-y-auto max-h-[640px]">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-200">Paridade & Variação PTAX (08:55)</h3>
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={pForm.diaRolagem}
                onChange={(e) => setPForm({ ...pForm, diaRolagem: e.target.checked })}
                className="accent-amber-500"
              />
              <span>Dia de Rolagem</span>
            </label>
          </div>

          {pForm.diaRolagem && (
            <div className="p-2.5 rounded border border-amber-500/40 bg-amber-950/20 text-amber-200 text-[11px]">
              Dia de Rolagem ativo: o cálculo de paridade fica neutralizado na transição de contrato; utilize o Casado FRP0 e Extremos.
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1">
              <span className="text-slate-400 block">Fechamento DOL D-1</span>
              <input
                type="number"
                step="0.5"
                value={pForm.fechamentoAnteriorDol}
                onChange={(e) => setPForm({ ...pForm, fechamentoAnteriorDol: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Variação DXY 08h55 (%)</span>
              <input
                type="number"
                step="0.01"
                value={pForm.variacaoDxy}
                onChange={(e) => setPForm({ ...pForm, variacaoDxy: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Contrato DI Ativo</span>
              <input
                type="text"
                value={pForm.contratoDiAtivo}
                onChange={(e) => setPForm({ ...pForm, contratoDiAtivo: e.target.value.toUpperCase() })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Taxa DI1 (% a.a.)</span>
              <input
                type="number"
                step="0.01"
                value={pForm.taxaDi}
                onChange={(e) => setPForm({ ...pForm, taxaDi: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Dólar Comercial</span>
              <input
                type="number"
                step="0.0001"
                value={pForm.dolarComercial}
                onChange={(e) => setPForm({ ...pForm, dolarComercial: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Dias Venc. DI (n-1)</span>
              <input
                type="number"
                step="1"
                value={pForm.diasVencimentoDi}
                onChange={(e) => setPForm({ ...pForm, diasVencimentoDi: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Casado FRP0 (08h30)</span>
              <input
                type="number"
                step="0.5"
                value={pForm.frp0Casado}
                onChange={(e) => setPForm({ ...pForm, frp0Casado: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-amber-500/40 rounded font-mono text-amber-300"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Delta (padrão 24)</span>
              <input
                type="number"
                step="0.5"
                value={pForm.delta}
                onChange={(e) => setPForm({ ...pForm, delta: Number(e.target.value) })}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyParidade()}
            className="w-full py-2 px-4 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Calculando...' : 'Recalcular Paridade & FRP0'}
          </button>

          <div className="pt-2 border-t border-[#232B3B] space-y-1.5 font-mono tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-400">Taxa Over ({pForm.diasVencimentoDi} DU)</span>
              <span className="text-slate-200">{paridade.taxaOverPct.toFixed(4)}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Máxima Paridade</span>
              <span className="text-red-400 font-semibold">{paridade.maximaParidade.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Preço Justo Paridade</span>
              <span className="text-amber-300 font-semibold">{paridade.precoJustoParidade.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Preço Justo B3 (FRP0)</span>
              <span className="text-amber-200 font-semibold">{paridade.precoJustoFrp0.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Preço Justo Externo</span>
              <span className="text-sky-300">{paridade.precoJustoExterno.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Mínima Paridade</span>
              <span className="text-emerald-400 font-semibold">{paridade.minimaParidade.toFixed(1)}</span>
            </div>
          </div>
        </div>
      )}

      {/* SubTab 3: Extremos WDO & Travas VTC */}
      {subTab === 'extremos_vtc' && (
        <div className="p-4 space-y-4 text-xs overflow-y-auto max-h-[640px]">
          <div className="space-y-2.5">
            <h3 className="font-semibold text-slate-200">Extremos WDO (Máx / Mín Anterior)</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400 block">Máxima D-1</span>
                <input
                  type="number"
                  step="0.5"
                  value={eForm.maxAnterior}
                  onChange={(e) => setEForm({ ...eForm, maxAnterior: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Mínima D-1</span>
                <input
                  type="number"
                  step="0.5"
                  value={eForm.minAnterior}
                  onChange={(e) => setEForm({ ...eForm, minAnterior: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums pt-1">
              <div className="p-2 rounded bg-[#0E131D] border border-[#232B3B]">
                <div className="text-slate-400">Extremos Alta</div>
                <div className="text-red-300">E1: {extremos.extremo1Alta.toFixed(1)}</div>
                <div className="text-red-400 font-semibold">E2: {extremos.extremo2Alta.toFixed(1)}</div>
                <div className="text-red-500 font-bold">E3: {extremos.extremo3Alta.toFixed(1)}</div>
              </div>
              <div className="p-2 rounded bg-[#0E131D] border border-[#232B3B]">
                <div className="text-slate-400">Extremos Baixa</div>
                <div className="text-emerald-300">E1: {extremos.extremo1Baixa.toFixed(1)}</div>
                <div className="text-emerald-400 font-semibold">E2: {extremos.extremo2Baixa.toFixed(1)}</div>
                <div className="text-emerald-500 font-bold">E3: {extremos.extremo3Baixa.toFixed(1)}</div>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-[#232B3B] space-y-2.5">
            <h3 className="font-semibold text-slate-200">Travas Estrangeiras VTC (10:00 – 10:15)</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400 block">PTAX 5 à Vista (10h)</span>
                <input
                  type="number"
                  step="0.5"
                  value={vForm.ptaxVista10h}
                  onChange={(e) => setVForm({ ...vForm, ptaxVista10h: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">FRP0 5m (&lt; 10h15)</span>
                <input
                  type="number"
                  step="0.5"
                  value={vForm.frp0FiveMin}
                  onChange={(e) => setVForm({ ...vForm, frp0FiveMin: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Delta Baixa Vol (%)</span>
                <input
                  type="number"
                  step="0.01"
                  value={vForm.deltaBaixaVol}
                  onChange={(e) => setVForm({ ...vForm, deltaBaixaVol: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400 block">Delta Alta Vol (%)</span>
                <input
                  type="number"
                  step="0.01"
                  value={vForm.deltaAltaVol}
                  onChange={(e) => setVForm({ ...vForm, deltaAltaVol: Number(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
                />
              </label>
            </div>

            <div className="p-2.5 rounded bg-[#0E131D] border border-[#232B3B] font-mono tabular-nums space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-400">Trava VTC Base</span>
                <span className="text-amber-300 font-semibold">{vtc.travaVtc.toFixed(1)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-red-400">Trava0 (Venda)</span>
                <span className="text-red-300">
                  {vtc.trava0Baixa.toFixed(1)} – {vtc.trava0Alta.toFixed(1)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-400">Trava1 (Compra)</span>
                <span className="text-emerald-300">
                  {vtc.trava1Baixa.toFixed(1)} – {vtc.trava1Alta.toFixed(1)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyExtremosVtc()}
            className="w-full py-2 px-4 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Atualizando...' : 'Atualizar Extremos & Travas VTC'}
          </button>
        </div>
      )}

      {/* SubTab 4: Curva DI Ponderada */}
      {subTab === 'curva_di' && (
        <div className="p-4 space-y-3 text-xs overflow-y-auto max-h-[640px]">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-slate-200">Curva DI1 Ponderada (2D)</h3>
            <span className={diWeighted.janelaValidaAte12h ? 'text-emerald-400' : 'text-amber-400'}>
              {diWeighted.janelaValidaAte12h ? 'Válida até 12h00' : 'Pós-12h00 BRT'}
            </span>
          </div>

          <div className="space-y-1.5">
            {diForm.map((node, idx) => (
              <div key={node.contrato} className="grid grid-cols-4 gap-1.5 items-center font-mono tabular-nums">
                <span className="text-slate-300 font-medium">{node.contrato}</span>
                <input
                  type="number"
                  step="0.01"
                  value={node.taxa}
                  onChange={(e) => {
                    const next = [...diForm];
                    next[idx] = { ...node, taxa: Number(e.target.value) };
                    setDiForm(next);
                  }}
                  className="px-2 py-1 bg-[#0B0E14] border border-[#232B3B] rounded text-slate-100"
                />
                <input
                  type="number"
                  step="1"
                  value={node.variacaoBps}
                  onChange={(e) => {
                    const next = [...diForm];
                    next[idx] = { ...node, variacaoBps: Number(e.target.value) };
                    setDiForm(next);
                  }}
                  className="px-2 py-1 bg-[#0B0E14] border border-[#232B3B] rounded text-slate-100"
                />
                <input
                  type="number"
                  step="1"
                  value={node.peso}
                  onChange={(e) => {
                    const next = [...diForm];
                    next[idx] = { ...node, peso: Number(e.target.value) };
                    setDiForm(next);
                  }}
                  className="px-2 py-1 bg-[#0B0E14] border border-[#232B3B] rounded text-slate-400"
                />
              </div>
            ))}
          </div>

          <div className="p-2.5 rounded bg-[#0E131D] border border-[#232B3B] font-mono tabular-nums space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Preço Ponderado DI</span>
              <span className="text-sky-300 font-semibold">{diWeighted.precoPonderadoDi.toFixed(1)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Diferença vs Atual</span>
              <span className={diWeighted.diferencaFechamento >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                {diWeighted.diferencaFechamento >= 0 ? '+' : ''}
                {diWeighted.diferencaFechamento.toFixed(1)} pts
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyDiCurve()}
            className="w-full py-2 px-4 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Calculando...' : 'Aplicar Curva DI'}
          </button>
        </div>
      )}
    </aside>
  );
}
