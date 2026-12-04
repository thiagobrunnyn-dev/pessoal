import {getOperator,recheckOperator} from './app-access';
import {RequestError} from './http-security';
/** General intake forms are internal. Token-based guest channels keep their separate guards. */
export async function requireIntakeOperator(){
  const op=await getOperator();
  if(!op||op.integrationId)throw new RequestError('Entre com uma conta cadastrada e autorizada para enviar solicitações.',401);
  await recheckOperator(op);
  return op;
}
