export type AssetCategory =
  | 'EUROPA'
  | 'EMERGENTE'
  | 'CAMBIO'
  | 'JUROS'
  | 'COMMODITIES'
  | 'INDICES';

export type Timeframe = 'M1' | 'M5' | 'M15' | 'H1' | 'H4' | 'D1';

export interface MacroQuote {
  symbol: string;
  label: string;
  category: AssetCategory;
  price: number;
  changePct: number;
  changeAbs: number;
  prevClose: number;
  source: 'LIVE' | 'BCB' | 'FALLBACK';
  updatedAt: string;
  wdoImpact: 'ALTA' | 'BAIXA' | 'NEUTRO';
  prioritySpot?: boolean;
}

export interface PtaxPreviewRow {
  hora: '10:00' | '11:00' | '12:00' | '13:00' | 'OFICIAL';
  valor: number | null;
  maxBand: number | null;
  minBand: number | null;
  status: 'DIVULGADA' | 'AGUARDANDO';
}

export interface BcbData {
  ptaxVendaD1: number;
  ptaxCompraD1: number;
  ptaxData: string;
  selicMeta: number;
  cdiDiario: number;
  ipcaMensal: number;
  focusCambio: number;
  ptaxPrevias: PtaxPreviewRow[];
  source: 'BCB_OLINDA' | 'FALLBACK';
}

export interface ParidadeInputs {
  fechamentoAnteriorDol: number;
  variacaoDxy: number;
  taxaDi: number;
  contratoDiAtivo: string;
  dolarComercial: number;
  diasVencimentoDi: number;
  diasUteisAno: number;
  delta: number;
  frp0Casado: number;
  diaRolagem: boolean;
}

export interface ExtremosInputs {
  maxAnterior: number;
  minAnterior: number;
}

export interface VtcInputs {
  ptaxVista10h: number;
  frp0FiveMin: number;
  diAnual: number;
  deltaBaixaVol: number;
  deltaAltaVol: number;
}

export interface DiCurveNode {
  contrato: string;
  taxa: number;
  peso: number;
  variacaoBps: number;
}

export interface DomOrderLevel {
  price: number;
  qty: number;
}

export interface B3BridgeTick {
  wdoLast: number | null;
  dolLast: number | null;
  ajusteAnterior: number | null;
  vwapB3: number | null;
  frp0: number | null;
  di1Rate: number | null;
  domBids?: DomOrderLevel[];
  domAsks?: DomOrderLevel[];
  aggressionBuy?: number | null;
  aggressionSell?: number | null;
  source: string;
  receivedAt: string | null;
}

export interface PriceLevelItem {
  id: string;
  label: string;
  group: 'STAT' | 'PARIDADE' | 'EXTREMO' | 'VTC' | 'VWAP' | 'DI';
  price: number;
  tone: 'resistance' | 'support' | 'fair' | 'accent';
  description: string;
}

export interface ParidadeOutputs {
  diaRolagem: boolean;
  taxaOverPct: number;
  dolarComercialPts: number;
  precoJustoParidade: number;
  maximaParidade: number;
  minimaParidade: number;
  precoJustoFrp0: number;
  precoJustoExterno: number;
}

export interface ExtremosOutputs {
  amplitudeAnterior: number;
  extremo1Alta: number;
  extremo1Baixa: number;
  extremo2Alta: number;
  extremo2Baixa: number;
  extremo3Alta: number;
  extremo3Baixa: number;
  degrauSetePontos: number;
}

export interface VtcOutputs {
  travaVtc: number;
  travaVtcVol: number;
  trava0Baixa: number;
  trava0Alta: number;
  trava1Baixa: number;
  trava1Alta: number;
}

export interface DiWeightedOutputs {
  precoPonderadoDi: number;
  diferencaFechamento: number;
  janelaValidaAte12h: boolean;
}

export interface SigmaBands {
  sigmaDailyPct: number;
  equilibrio: number;
  maximaExtrema15: number;
  maximaProvavel10: number;
  minimaProvavel10: number;
  minimaExtrema15: number;
}

export interface Candle5m {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TimeValuePoint {
  time: number;
  value: number;
}

export interface MacdPoint {
  time: number;
  macd: number;
  signal: number;
  histogram: number;
}

export interface StochPoint {
  time: number;
  k: number;
  d: number;
}

export type FiboLifecycleStatus =
  | 'AGUARDANDO_PERNA'
  | 'TRAVADA_ESTRUTURA'
  | 'EM_ZONA_20'
  | 'EM_ZONA_80'
  | 'RESPEITOU_AGUARDANDO_ROMPIMENTO'
  | 'RECALCULADA_CHOCH_BOS';

export type FiboStructureEvent =
  | 'AGUARDANDO'
  | 'INICIAL_DIA'
  | 'CHOCH'
  | 'BOS'
  | 'ALVO_ATINGIDO';

export interface FiboDollarSetup {
  active: boolean;
  anchorTimeframe: 'M1';
  direction: 'UP' | 'DOWN';
  swingHigh: number;
  swingLow: number;
  swingHighTime: number | null;
  swingLowTime: number | null;
  legPoints: number;
  level0: number;
  level20: number;
  level50: number;
  level80: number;
  level100: number;
  structureBroken: boolean;
  triggerZone: '20%' | '80%' | 'NONE';
  touchedZone: '20%' | '80%' | 'NONE';
  respectConfirmed: boolean;
  targetReached: boolean;
  status: FiboLifecycleStatus;
  structureEvent: FiboStructureEvent;
  recalcCount: number;
  statusReason: string;
}

export interface DomLevelRow {
  price: number;
  bidQty: number;
  askQty: number;
  vapVolume: number;
  deltaVolume: number;
  markerLabel: string | null;
  markerTone: 'resistance' | 'support' | 'fair' | null;
  isLastPrice: boolean;
}

export interface SuperDomSnapshot {
  mode: 'LIVE_RTD' | 'ESTIMATED_VAP';
  currentPrice: number;
  totalBidQty: number;
  totalAskQty: number;
  volumeRatio20: number;
  absorptionSignal: 'ABSORCAO_VENDA' | 'ABSORCAO_COMPRA' | 'EQUILIBRADO';
  summary: string;
  rows: DomLevelRow[];
}

export interface EntryActionPlan {
  action: 'COMPRA' | 'VENDA' | 'AGUARDAR';
  entryPrice: number | null;
  stopRef: number | null;
  targetRef: number | null;
  summary: string;
}

export interface ReversalTriggerState {
  active: boolean;
  blockedByCalendar: boolean;
  type: 'REVERSAO_TOPO' | 'REVERSAO_FUNDO' | 'AGUARDANDO';
  reasons: string[];
  price: number | null;
  time: number | null;
  bandHit: string | null;
  bollingerBreach: boolean;
  macdMomentumLoss: boolean;
  stochDivergence: boolean;
  fiboConfluence: boolean;
  volumeConfirmed: boolean;
  volumeRatio: number;
  entryPlan: EntryActionPlan;
}

export interface TriggerCandleMarker {
  time: number;
  side: 'COMPRA' | 'VENDA';
}

export interface TechnicalAnalysis {
  bollingerUpper: TimeValuePoint[];
  bollingerMid: TimeValuePoint[];
  bollingerLower: TimeValuePoint[];
  mm9: TimeValuePoint[];
  mm81: TimeValuePoint[];
  macd: MacdPoint[];
  stochastic: StochPoint[];
  vwapDaily: TimeValuePoint[];
  vwapD1: number;
  vwapD2: number;
  anchoredVwaps: {
    label: string;
    hourBrt: string;
    price: number;
  }[];
  fibo: FiboDollarSetup;
  reversal: ReversalTriggerState;
  triggerCandles: TriggerCandleMarker[];
  superDom: SuperDomSnapshot;
  reversalMarkers: {
    time: number;
    position: 'aboveBar' | 'belowBar';
    color: string;
    shape: 'arrowDown' | 'arrowUp';
    text: string;
  }[];
}

export interface MacroDiagnostic {
  score: number;
  vies: 'VIÉS DE ALTA' | 'VIÉS DE BAIXA' | 'LATERAL / CUIDADO COM DIVERGÊNCIA';
  panoramaResumo: string;
  alertas: {
    id: string;
    severity: 'ALTA' | 'ATENCAO' | 'INFO';
    titulo: string;
    descricao: string;
  }[];
  europaDeltaPct: number;
  usdMxnDeltaPct: number;
  dxyDeltaPct: number;
  us10yDeltaPct: number;
  vixDeltaPct: number;
  commoditiesDeltaPct: number;
}

export interface EconomicEvent {
  id: string;
  timeBrt: string;
  country: 'BR' | 'US' | 'EU';
  title: string;
  impact: 'ALTO' | 'MEDIO' | 'BAIXO';
  forecast: string;
  previous: string;
  actual: string;
  isLockoutTrigger: boolean;
}

export interface LockoutStatus {
  active: boolean;
  eventTitle: string | null;
  eventTimeBrt: string | null;
  minutesDelta: number | null;
  reason: string | null;
}

export interface RoutineStatus {
  timeBrt: string;
  label: string;
  completed: boolean;
  lastRun: string | null;
}

export interface TerminalStatePayload {
  updatedAt: string;
  brtClock: string;
  timeframe: Timeframe;
  quotes: MacroQuote[];
  bcb: BcbData;
  b3Bridge: B3BridgeTick;
  paridadeInputs: ParidadeInputs;
  extremosInputs: ExtremosInputs;
  vtcInputs: VtcInputs;
  diCurve: DiCurveNode[];
  paridade: ParidadeOutputs;
  extremos: ExtremosOutputs;
  vtc: VtcOutputs;
  diWeighted: DiWeightedOutputs;
  sigma: SigmaBands;
  levels: PriceLevelItem[];
  candles: Candle5m[];
  technicals: TechnicalAnalysis;
  diagnostic: MacroDiagnostic;
  calendar: EconomicEvent[];
  lockout: LockoutStatus;
  routines: RoutineStatus[];
  testLockoutOverride: boolean;
}
