import { useState } from 'react';
import { Radio, X } from 'lucide-react';
import type { B3BridgeTick } from '../types/terminal.ts';

interface B3BridgeModalProps {
  open: boolean;
  bridge: B3BridgeTick;
  defaultWdo: number;
  onClose: () => void;
  onTickSent: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export function B3BridgeModal({
  open,
  bridge,
  defaultWdo,
  onClose,
  onTickSent,
  onNotify,
}: B3BridgeModalProps) {
  const [wdoLast, setWdoLast] = useState<string>(String(bridge.wdoLast ?? defaultWdo.toFixed(1)));
  const [ajusteAnterior, setAjusteAnterior] = useState<string>(
    String(bridge.ajusteAnterior ?? defaultWdo.toFixed(1))
  );
  const [vwapB3, setVwapB3] = useState<string>(String(bridge.vwapB3 ?? defaultWdo.toFixed(1)));
  const [frp0, setFrp0] = useState<string>(String(bridge.frp0 ?? 22.5));
  const [di1Rate, setDi1Rate] = useState<string>(String(bridge.di1Rate ?? 14.15));
  const [sending, setSending] = useState(false);

  if (!open) return null;

  const handleSendTick = async (simulateTrigger?: 'COMPRA' | 'VENDA') => {
    setSending(true);
    try {
      const res = await fetch('/api/b3-tick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          wdo_last: simulateTrigger ? undefined : Number(wdoLast),
          ajuste_anterior: Number(ajusteAnterior),
          vwap: Number(vwapB3),
          frp0: Number(frp0),
          di1_rate: Number(di1Rate),
          simulate_trigger: simulateTrigger,
          source: simulateTrigger ? `Teste Gatilho ${simulateTrigger}` : 'Simulador RTD / MT5',
        }),
      });
      if (!res.ok) {
        onNotify('Erro ao enviar tick para a Bridge B3.');
        return;
      }
      await onTickSent();
      onNotify(
        simulateTrigger
          ? `Gatilho de ${simulateTrigger} simulado na marcação com Book e Volume.`
          : `Tick B3 atualizado: WDO ${Number(wdoLast).toFixed(1)}`
      );
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[#121721] border border-[#232B3B] rounded-lg w-full max-w-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232B3B] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Ponte Tempo Real B3 (MetaTrader 5 / Excel RTD)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
            aria-label="Fechar modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          <div className="p-3 rounded bg-[#0E131D] border border-[#232B3B] space-y-1">
            <div className="text-slate-400">Endpoint de Ingestão (Preço + SuperDOM)</div>
            <div className="font-mono text-amber-300">POST /api/b3-tick</div>
            <div className="text-slate-400 pt-1">
              Aceita <span className="font-mono text-slate-300">wdo_last, ajuste_anterior, vwap, frp0, dom_bids, dom_asks</span>.
              Status: <span className="text-slate-200 font-medium">{bridge.source}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400 block">Último WDO (pts)</span>
              <input
                type="number"
                step="0.5"
                value={wdoLast}
                onChange={(e) => setWdoLast(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">Ajuste Anterior B3</span>
              <input
                type="number"
                step="0.5"
                value={ajusteAnterior}
                onChange={(e) => setAjusteAnterior(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">VWAP B3 (pts)</span>
              <input
                type="number"
                step="0.5"
                value={vwapB3}
                onChange={(e) => setVwapB3(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400 block">FRP0 (Casado)</span>
              <input
                type="number"
                step="0.5"
                value={frp0}
                onChange={(e) => setFrp0(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
            <label className="space-y-1 col-span-2">
              <span className="text-slate-400 block">Taxa DI1 Ativa (% a.a.)</span>
              <input
                type="number"
                step="0.01"
                value={di1Rate}
                onChange={(e) => setDi1Rate(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0B0E14] border border-[#232B3B] rounded font-mono text-slate-100"
              />
            </label>
          </div>

          <div className="p-3 rounded bg-[#0E131D] border border-[#232B3B] space-y-2">
            <div className="text-slate-300 font-medium">
              Testar Gatilho Completo (Vela Colorida + SuperDOM + Voz)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendTick('COMPRA')}
                className="py-1.5 px-3 rounded border border-cyan-500/50 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/50 font-semibold cursor-pointer"
              >
                Simular COMPRA (-1σ)
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendTick('VENDA')}
                className="py-1.5 px-3 rounded border border-pink-500/50 bg-pink-950/40 text-pink-200 hover:bg-pink-900/50 font-semibold cursor-pointer"
              >
                Simular VENDA (+1σ)
              </button>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded border border-[#232B3B] text-slate-300 hover:bg-[#1A202E] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSendTick()}
              className="px-4 py-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold cursor-pointer disabled:opacity-60"
            >
              {sending ? 'Enviando...' : 'Injetar Tick B3'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
