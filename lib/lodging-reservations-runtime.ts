import {getOperator,recheckOperator,operatorGuard} from './app-access';
import {all,first,db,noCache} from './maintenance';
import {isRegionalRequest} from './regional-access';
import {createLodgingReservationsApi} from './lodging-reservations-api';
export const lodgingReservationsApi=createLodgingReservationsApi({getOperator,recheckOperator,operatorGuard,all,first,db,noCache,regional:isRegionalRequest});
