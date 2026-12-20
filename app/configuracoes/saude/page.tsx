import {requireAdministrator} from '../../../lib/app-access';
import HealthDashboard from './health-dashboard';

export const dynamic='force-dynamic';
export const metadata={title:'Saúde das integrações | Mobiliza'};

export default async function Page(){
  await requireAdministrator('/configuracoes/saude');
  return <HealthDashboard/>;
}
