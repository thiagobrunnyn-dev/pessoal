import {BRAZIL_STATES} from '../../lib/brazil-states';
import {propertyCapacityDiffers} from '../../lib/property-capacity';
import {catalogDistribution} from './catalog-distribution';
import MetricChart from './metric-chart';
import {PropertySparks} from './housing-sparks';

type Property = {state_code?: string | null; declared_slots?: number | null; confirmed_room_capacity?: number | null; created_at?:string|null};

export default function PropertyCharts({properties, stateFilter, setStateFilter}: {
  properties: Property[]; stateFilter: string; setStateFilter: (value: string) => void;
}) {
  if (!properties.length) return null;
  const status = (p:Property) => p.confirmed_room_capacity == null ? 'pending' : p.declared_slots == null ? 'undeclared'
    : propertyCapacityDiffers(p.declared_slots,p.confirmed_room_capacity) ? 'different' : 'matching';
  return <PropertySparks properties={properties}>{({today,series,seriesLabel})=>{
    const part=(key:ReturnType<typeof status>)=>{
      const matches=(p:Property)=>status(p)===key;
      return {value:properties.filter(matches).length,series:series?.(matches)};
    };
    const states = catalogDistribution(properties, p => p.state_code || '__unknown__', 'Demais estados', uf => ({
      label: uf === '__unknown__' ? 'UF a confirmar' : BRAZIL_STATES[uf as keyof typeof BRAZIL_STATES] || uf,
      active: stateFilter === uf, onClick: () => setStateFilter(stateFilter === uf ? '' : uf),
    }),series);
    return <div className="op-chart-grid">
      <MetricChart title="Conferência de vagas" caption="Vagas declaradas e capacidade dos quartos nos imóveis da lista." totalLabel="Imóveis" today={today} seriesLabel={seriesLabel} variant="ring" parts={[
        {label: 'Totais iguais', ...part('matching'), tone: 'teal'},
        {label: 'Totais divergentes', ...part('different'), tone: 'red'},
        {label: 'Quartos a confirmar', ...part('pending'), tone: 'orange'},
        {label: 'Falta declarar vagas', ...part('undeclared'), tone: 'slate'},
      ]}/>
      <MetricChart title="Imóveis por estado" caption="Selecione um estado para aplicar ou remover o filtro." totalLabel="Imóveis" today={today} seriesLabel={seriesLabel} variant="bars" parts={states}/>
    </div>;
  }}</PropertySparks>;
}
