'use client';

import {Inbox, Search, ClipboardCheck, CircleCheck, Wrench, ShoppingCart, Package, Star} from 'lucide-react';
import {dailySeries} from './metric-series';
import {PeriodSparks, type Period} from './period-sparks';
import MetricChart, {type ChartTone, type MetricPart} from './metric-chart';

type RequestRow = {kind: string; status: string; received_at: string};
type RequestDistributionProps = {
  rows: RequestRow[];
  partial: boolean;
  kinds: Record<string, string>;
  statuses: Record<string, string>;
  kind: string;
  status: string;
  onKind: (value: string) => void;
  onStatus: (value: string) => void;
};

const tones: Record<string, ChartTone> = {
  received: 'blue', reviewing: 'orange', linked_order: 'teal', approved: 'teal', closed: 'slate',
  maintenance: 'blue', purchase: 'teal', material: 'teal', rating: 'violet',
};

const icons: Record<string, typeof Inbox> = {
  received: Inbox, reviewing: Search, linked_order: ClipboardCheck, approved: ClipboardCheck, closed: CircleCheck,
  maintenance: Wrench, purchase: ShoppingCart, material: Package, rating: Star,
};

export default function RequestDistribution(props: RequestDistributionProps) {
  const {rows, partial, statuses}=props;
  if(!rows.length)return null;
  const purchases=Object.hasOwn(statuses,'approved');
  return <PeriodSparks rows={rows} title="Solicitações por etapa" partial={partial}
    caption="Situação atual por data de recebimento" seriesLabel="Entradas" dateOf={row=>row.received_at}
    fields={[
      {label:'Recebidas',icon:Inbox,tone:'blue',get:row=>Number(row.status==='received'),detail:'Aguardando análise'},
      {label:'Em análise',icon:Search,tone:'orange',get:row=>Number(row.status==='reviewing'),detail:'Em avaliação pela equipe'},
      {label:purchases?'Encaminhadas ou aprovadas':'Encaminhadas para OS',icon:ClipboardCheck,tone:'blue',
        get:row=>Number(row.status==='linked_order'||row.status==='approved'),detail:purchases?'Com OS ou compra aprovada':'Com ordem de serviço'},
      {label:'Encerradas',icon:CircleCheck,tone:'teal',get:row=>Number(row.status==='closed'),detail:'Triagem encerrada'},
    ]}>
    {period=><RequestBreakdown {...props} period={period}/>}
  </PeriodSparks>;
}

export function RequestBreakdown({rows, partial, kinds, statuses, kind, status, onKind, onStatus, period}: RequestDistributionProps & {period?:Period}) {
  if (!rows.length) return null;

  const series = partial ? undefined : dailySeries(rows, row => row.received_at,period?.today,period?.byMonth);
  const seriesLabel = series ? 'Entradas' : undefined;

  function parts(field: 'kind' | 'status', options: Record<string, string>, selected: string, onFilter: (value: string) => void) {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row[field], (counts.get(row[field]) ?? 0) + 1);
    const result: MetricPart[] = [];
    for (const [key, label] of Object.entries(options)) {
      const value = counts.get(key);
      if (!value) continue;
      counts.delete(key);
      const Icon = icons[key];
      result.push({
        label, value, tone: tones[key], active: selected === key,
        series: series?.(row => row[field] === key),
        icon: Icon && <Icon size={16} aria-hidden="true"/>,
        onClick: () => onFilter(selected === key ? '' : key),
      });
    }
    // Keep the total in sync with the list even if the API introduces a new code.
    if (counts.size) result.push({
      label: field === 'kind' ? 'Outros tipos' : 'Outras situações',
      value: Array.from(counts.values()).reduce((a, b) => a + b, 0),
      tone: 'slate', series: series?.(row => counts.has(row[field])),
    });
    return result;
  }

  const caption = partial ? 'Parcial · apenas registros carregados' : 'Registros da consulta atual';
  return <div className="op-chart-grid">
    <MetricChart title="Por situação" caption={caption} seriesLabel={seriesLabel} totalLabel="Registros" variant="ring"
      parts={parts('status', statuses, status, onStatus)}/>
    <MetricChart title="Por tipo" caption={caption} seriesLabel={seriesLabel} totalLabel="Registros" variant="bars"
      parts={parts('kind', kinds, kind, onKind)}/>
  </div>;
}
