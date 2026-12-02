import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import type { EconomicEvent, LockoutStatus, RoutineStatus } from '../types/terminal.ts';

interface CalendarTabProps {
  calendar: EconomicEvent[];
  lockout: LockoutStatus;
  routines: RoutineStatus[];
  brtClock: string;
  testLockoutOverride: boolean;
  onToggleTestLockout: (nextVal: boolean) => Promise<void>;
}

export function CalendarTab({
  calendar,
  lockout,
  routines,
  brtClock,
  testLockoutOverride,
  onToggleTestLockout,
}: CalendarTabProps) {
  const [impactFilter, setImpactFilter] = useState<'ALL' | 'ALTO' | 'MEDIO' | 'BAIXO'>('ALL');
  const [countryFilter, setCountryFilter] = useState<'ALL' | 'BR' | 'US'>('ALL');

  const filtered = calendar.filter((ev) => {
    if (impactFilter !== 'ALL' && ev.impact !== impactFilter) return false;
    if (countryFilter !== 'ALL' && ev.country !== countryFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Automatic ±15m Reversal Lockout Banner */}
      {lockout.active ? (
        <div className="bg-red-950/50 border border-red-600/70 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold text-red-200 tracking-wide">
                BLOQUEIO DE REVERSÃO ATIVO — JANELA DE ALTO IMPACTO (±15 MIN)
              </h2>
              <p className="text-xs text-red-100/90 mt-1">{lockout.reason}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void onToggleTestLockout(false)}
            className="px-3 py-1.5 text-xs font-medium rounded border border-red-400/60 bg-red-900/50 text-red-100 hover:bg-red-800/70 transition-colors cursor-pointer"
          >
            {testLockoutOverride ? 'Desativar Simulação ±15m' : 'Janela Real Ativa'}
          </button>
        </div>
      ) : (
        <div className="bg-[#121721] border border-[#232B3B] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Janela Operacional Liberada — Sem Eventos Críticos em ±15 Minutos
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Relógio atual: <span className="font-mono text-slate-200">{brtClock}</span> · O bloqueio vermelho automático dispara 15 min antes/depois de Payroll, CPI, Copom ou FOMC.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onToggleTestLockout(!testLockoutOverride)}
            className="px-3.5 py-2 text-xs font-medium rounded border border-[#2D384D] bg-[#0E131D] text-slate-200 hover:border-red-500/60 hover:text-red-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            Simular Bloqueio ±15m
          </button>
        </div>
      )}

      {/* Institutional BRT Routines Timeline */}
      <section className="bg-[#121721] border border-[#232B3B] rounded-lg p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Roteiro Diário Institucional (Horário de Brasília · BRT)
          </h3>
          <span className="text-xs text-slate-400">
            Agendador automático integrado · 07:45 / 09:00 / 10:00 / 10:30
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {routines.map((r) => (
            <div
              key={r.timeBrt}
              className={`p-3 rounded border ${
                r.completed
                  ? 'bg-[#0E131D] border-emerald-500/40'
                  : 'bg-[#0E131D] border-[#232B3B]'
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="font-mono font-semibold text-amber-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  {r.timeBrt} BRT
                </span>
                <span className={r.completed ? 'text-emerald-400 font-medium' : 'text-slate-500'}>
                  {r.completed ? 'Executada' : 'Agendada'}
                </span>
              </div>
              <div className="text-xs text-slate-200 font-medium">{r.label}</div>
              {r.lastRun && (
                <div className="text-[11px] text-slate-500 font-mono mt-1">{r.lastRun}</div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Economic Calendar Table */}
      <section className="bg-[#121721] border border-[#232B3B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232B3B] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Agenda Econômica Brasil & EUA (BRT)
            </h3>
            <p className="text-xs text-slate-400">
              Eventos marcados com Trava ±15m suspendem automaticamente alertas de reversão.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 rounded bg-[#0E131D] border border-[#232B3B]">
              {(['ALL', 'ALTO', 'MEDIO', 'BAIXO'] as const).map((imp) => (
                <button
                  key={imp}
                  type="button"
                  onClick={() => setImpactFilter(imp)}
                  className={`px-2.5 py-1 text-xs rounded font-medium transition-colors cursor-pointer ${
                    impactFilter === imp
                      ? 'bg-[#1E2738] text-amber-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {imp === 'ALL' ? 'Todos' : imp}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 rounded bg-[#0E131D] border border-[#232B3B]">
              {(['ALL', 'BR', 'US'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCountryFilter(c)}
                  className={`px-2.5 py-1 text-xs rounded font-medium transition-colors cursor-pointer ${
                    countryFilter === c
                      ? 'bg-[#1E2738] text-sky-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c === 'ALL' ? 'BR + EUA' : c}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#232B3B] bg-[#0E131D] text-slate-400">
                <th className="py-2.5 px-4 font-medium">Hora BRT</th>
                <th className="py-2.5 px-4 font-medium">País</th>
                <th className="py-2.5 px-4 font-medium">Indicador / Evento</th>
                <th className="py-2.5 px-4 font-medium">Impacto</th>
                <th className="py-2.5 px-4 font-medium text-right">Projeção</th>
                <th className="py-2.5 px-4 font-medium text-right">Anterior</th>
                <th className="py-2.5 px-4 font-medium text-right">Atual / Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202E]">
              {filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-[#161D2B] transition-colors">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-200 font-semibold whitespace-nowrap">
                    {ev.timeBrt}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-300">{ev.country}</td>
                  <td className="py-2.5 px-4 text-slate-200">
                    <div className="font-medium">{ev.title}</div>
                    {ev.isLockoutTrigger && (
                      <div className="text-[11px] text-red-400 mt-0.5">
                        Ativa Bloqueio de Reversão ±15 min
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                    <span
                      className={
                        ev.impact === 'ALTO'
                          ? 'text-red-400'
                          : ev.impact === 'MEDIO'
                            ? 'text-amber-300'
                            : 'text-slate-400'
                      }
                    >
                      {ev.impact}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-300">
                    {ev.forecast}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-400">
                    {ev.previous}
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-200">
                    {ev.actual}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
