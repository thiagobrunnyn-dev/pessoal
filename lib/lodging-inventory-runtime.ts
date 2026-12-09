import {getOperator,recheckOperator,operatorGuard,canAdminister} from './app-access';
import {db,first,noCache} from './maintenance';
import {isRegionalRequest} from './regional-access';
import {createLodgingInventoryApi} from './lodging-inventory-api';
export const lodgingInventoryApi=createLodgingInventoryApi({getOperator,recheckOperator,operatorGuard,canAdminister,db,first,noCache,isRegionalRequest});
