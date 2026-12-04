import {requireOperator} from '../../../lib/app-access';
import RequestIntakeForm from '../../components/request-intake-form';
export const dynamic='force-dynamic';
export const metadata={title:{absolute:'Pedido de compra | MOBILIZA FACILITIES'},robots:{index:false,follow:false},referrer:'no-referrer'};
export default async function Page(){await requireOperator('/formularios/compra');return <RequestIntakeForm kind="purchase"/>;}
