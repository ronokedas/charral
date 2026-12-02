import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import type { MacroQuote, SigmaBands } from '../types/terminal.ts';

interface DockerFileItem {
  path: string;
  content: string;
}

interface MatrixAndDockerTabProps {
  quotes: MacroQuote[];
  sigma: SigmaBands;
  onNotify: (msg: string) => void;
}

interface MatrixRow {
  ativo: string;
  regra: string;
  impactoWdo: string;
  erroComum: string;
  prioridade: 'CRÍTICA' | 'ALTA' | 'APOIO';
}

const MATRIX_ROWS: MatrixRow[] = [
  {
    ativo: 'Europa (Euro Stoxx 50 / DAX)',
    regra: 'Correlação inversa com o Dólar na B3',
    impactoWdo: 'Europa sobe forte -> Dólar cai. Europa cai -> Dólar sobe (98-99% de aderência sem ruído fiscal local).',
    erroComum: 'Ignorar a abertura europeia e olhar dezenas de ativos secundários ruidosos (como superfície delta isolada).',
    prioridade: 'CRÍTICA',
  },
  {
    ativo: 'USD/MXN (Peso Mexicano)',
    regra: 'Correlação direta máxima entre emergentes',
    impactoWdo: 'USD/MXN sobe -> WDO tende a subir. USD/MXN cai -> WDO tende a recuar no mesmo fluxo de risco.',
    erroComum: 'Operar WDO contra o movimento sincronizado de USD/MXN + Europa sem fluxo doméstico que justifique.',
    prioridade: 'CRÍTICA',
  },
  {
    ativo: 'DXY (Índice Dólar Global)',
    regra: 'Captura oficial às 08:55 BRT na Paridade',
    impactoWdo: 'DXY positivo frente ao fechamento D-1 puxa o preço justo de abertura do WDO para cima.',
    erroComum: 'Seguir DXY cegamente quando EuroStoxx, Commodities e VIX estão compensando a pressão no Real.',
    prioridade: 'ALTA',
  },
  {
    ativo: 'Treasuries (10Y e 5Y EUA)',
    regra: 'Juros longos dos EUA x Ouro',
    impactoWdo: 'Alta nos yields americanos drena liquidez de emergentes, pressionando DI futuro e WDO para cima.',
    erroComum: 'Subestimar alta simultânea de Treasury 10Y + Ouro (sinal de estagflação/risco inflacionário agudo).',
    prioridade: 'ALTA',
  },
  {
    ativo: 'VIX (Volatilidade Implícita S&P)',
    regra: 'Termômetro de aversão global a risco',
    impactoWdo: 'Disparada do VIX gera busca por dólar defensivo; queda firme do VIX alivia pressão compradora no WDO.',
    erroComum: 'Vender topo em ±1σ durante expansão acelerada do VIX sem perda de momentum no MACD/Estocástico.',
    prioridade: 'ALTA',
  },
  {
    ativo: 'Petróleo Brent & Soja (CBOT)',
    regra: 'Fluxo comercial exportador brasileiro',
    impactoWdo: 'Alta forte combinada de Brent e Soja atrai fluxo comercial para o Brasil e segura disparadas do dólar.',
    erroComum: 'Comprar rompimento de máxima no WDO quando DXY sobe leve, mas commodities agrícolas/energia disparam.',
    prioridade: 'APOIO',
  },
  {
    ativo: 'PTAX (Prévias 10h, 11h, 12h, 13h) & VTC',
    regra: 'Formação oficial de taxa e Travas Estrangeiras',
    impactoWdo: 'Preço tende a gravitar pelas bandas da PTAX à vista e defender as barreiras Trava0/Trava1 calculadas às 10:15.',
    erroComum: 'Ignorar o último candle de 5m do FRP0 antes das 10:15 BRT ou manter paridade ativa em Dia de Rolagem.',
    prioridade: 'CRÍTICA',
  },
  {
    ativo: 'DOL (Cheio) vs WDO (Mini) & Fibo 20/50/80',
    regra: 'Institucional opera no Cheio e consome liquidez no Mini',
    impactoWdo: 'Pernas >= 10 pts validam Fibo 0-20-50-80-100; entradas em reteste de 20%/80% após quebra de estrutura.',
    erroComum: 'Usar retração clássica de 61.8% no WDO — zona clássica de violinada ("fumo") e captura de stops.',
    prioridade: 'CRÍTICA',
  },
];

export function MatrixAndDockerTab({ quotes, sigma, onNotify }: MatrixAndDockerTabProps) {
  const [dockerFiles, setDockerFiles] = useState<DockerFileItem[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('docker-compose.yml');
  const [copiedFile, setCopiedFile] = useState(false);

  useEffect(() => {
    fetch('/api/docker-files')
      .then((r) => r.json())
      .then((data: { files?: DockerFileItem[] }) => {
        if (Array.isArray(data.files) && data.files.length > 0) {
          setDockerFiles(data.files);
          setSelectedPath(data.files[0].path);
        }
      })
      .catch(() => {
        // Non-fatal
      });
  }, []);

  const activeFile = dockerFiles.find((f) => f.path === selectedPath) ?? dockerFiles[0];

  const handleCopyFile = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopiedFile(true);
    onNotify(`Código de ${activeFile.path} copiado.`);
    setTimeout(() => setCopiedFile(false), 1800);
  };

  const handleDownloadFile = () => {
    if (!activeFile) return;
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() ?? 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Volatility & Technical Confluence Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-[#121721] border border-[#232B3B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Volatilidade Logarítmica 20 Dias (σ)</div>
          <div className="text-2xl font-mono font-bold text-amber-300 mt-1 tabular-nums">
            {sigma.sigmaDailyPct.toFixed(2)}% ao dia
          </div>
          <p className="text-xs text-slate-400 mt-2">
            Define os desvios ±1σ ({sigma.maximaProvavel10.toFixed(1)} / {sigma.minimaProvavel10.toFixed(1)}) e exaustão institucional ±1.5σ ({sigma.maximaExtrema15.toFixed(1)} / {sigma.minimaExtrema15.toFixed(1)}) a partir do equilíbrio em {sigma.equilibrio.toFixed(1)}.
          </p>
        </div>

        <div className="bg-[#121721] border border-[#232B3B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Regra de Gatilho de Reversão (5m)</div>
          <div className="text-sm font-semibold text-slate-100 mt-1">
            Confluência Tripla Obrigatória
          </div>
          <p className="text-xs text-slate-400 mt-2">
            1) Toque em ±1σ, ±1.5σ, Extremo WDO ou Trava VTC · 2) Rompimento da Banda de Bollinger (20,2) · 3) Perda de momentum no histograma MACD (12,26,9) + virada do Estocástico Pleno (14,3).
          </p>
        </div>

        <div className="bg-[#121721] border border-[#232B3B] rounded-lg p-4">
          <div className="text-xs text-slate-400">Drivers Globais Prioritários (Live)</div>
          <div className="mt-2 space-y-1.5 font-mono text-xs tabular-nums">
            {quotes
              .filter((q) => q.prioritySpot || q.symbol === 'DX-Y.NYB' || q.symbol === '^TNX')
              .map((q) => (
                <div key={q.symbol} className="flex items-center justify-between">
                  <span className="text-slate-300">{q.label}</span>
                  <div className="flex items-center gap-2">
                    <span className={q.changePct >= 0 ? 'text-emerald-400 font-semibold' : 'text-red-400 font-semibold'}>
                      {q.changePct >= 0 ? '+' : ''}
                      {q.changePct.toFixed(2)}%
                    </span>
                    <span className="text-slate-500 font-sans text-[11px]">
                      · WDO {q.wdoImpact}
                    </span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </section>

      {/* Institutional Asset Impact & Misread Matrix */}
      <section className="bg-[#121721] border border-[#232B3B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232B3B] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Matriz de Leitura Institucional & Armadilhas de Mercado (WDO / DOL)
            </h2>
            <p className="text-xs text-slate-400">
              Guia de consulta rápida alinhado ao protocolo operacional da mentoria.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#232B3B] bg-[#0E131D] text-slate-400">
                <th className="py-2.5 px-4 font-medium">Ativo / Estrutura</th>
                <th className="py-2.5 px-4 font-medium">Prioridade</th>
                <th className="py-2.5 px-4 font-medium">Como Impacta o WDO</th>
                <th className="py-2.5 px-4 font-medium">Onde o Mercado Erra a Leitura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202E]">
              {MATRIX_ROWS.map((row) => (
                <tr key={row.ativo} className="hover:bg-[#161D2B] transition-colors align-top">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-100">{row.ativo}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{row.regra}</div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap font-mono">
                    <span
                      className={
                        row.prioridade === 'CRÍTICA'
                          ? 'text-amber-300 font-semibold'
                          : row.prioridade === 'ALTA'
                            ? 'text-sky-300'
                            : 'text-slate-400'
                      }
                    >
                      {row.prioridade}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-300 leading-relaxed">{row.impactoWdo}</td>
                  <td className="py-3 px-4 text-red-300/90 leading-relaxed">{row.erroComum}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Docker + Python FastAPI Delivery Explorer */}
      <section className="bg-[#121721] border border-[#232B3B] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#232B3B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileCode2 className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Pacote Docker + Python FastAPI (Pronto para Execução Local)
              </h2>
              <p className="text-xs text-slate-400">
                Arquivos completos em <span className="font-mono text-slate-300">docker-fastapi/</span> · Execute <span className="font-mono text-amber-300">docker-compose up --build</span> para rodar o stack Python 3.11 + APScheduler.
              </p>
            </div>
          </div>

          {activeFile && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyFile()}
                className="px-3 py-1.5 text-xs font-medium rounded border border-[#2D384D] bg-[#0E131D] text-slate-200 hover:bg-[#1E2738] flex items-center gap-1.5 cursor-pointer"
              >
                {copiedFile ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFile ? 'Copiado' : 'Copiar Código'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadFile}
                className="px-3 py-1.5 text-xs font-medium rounded bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar Arquivo</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-[#232B3B] bg-[#0E131D] p-2 space-y-1">
            {dockerFiles.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => setSelectedPath(f.path)}
                className={`w-full text-left px-3 py-2 rounded text-xs font-mono transition-colors cursor-pointer ${
                  selectedPath === f.path
                    ? 'bg-[#1E2738] text-amber-300 font-semibold'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#151C28]'
                }`}
              >
                {f.path}
              </button>
            ))}
          </div>

          <div className="lg:col-span-9 bg-[#090C11] p-4 overflow-x-auto max-h-[420px]">
            <pre className="text-xs font-mono text-slate-300 leading-relaxed whitespace-pre">
              {activeFile?.content ?? 'Carregando arquivos Docker/FastAPI...'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
