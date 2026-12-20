import {notFound} from 'next/navigation';
import {requireAdministrator} from '../../../lib/app-access';
import {isRegionalRequest} from '../../../lib/regional-access';
import {listUtilityBills} from '../../../lib/utility-bills-server';
import UtilityBillsPage from './utility-bills-page';

const path = '/configuracoes/contas-de-consumo';
export const dynamic = 'force-dynamic';
export const metadata = {title: 'Contas de água e luz | Mobiliza'};

export default async function Page() {
  const operator = await requireAdministrator(path);
  if (isRegionalRequest()) notFound();
  return <UtilityBillsPage initial={await listUtilityBills(operator, new URLSearchParams())}/>;
}
