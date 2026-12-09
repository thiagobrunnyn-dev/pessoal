import {getOperator, operatorGuard, recheckOperator} from './app-access';
import {createLodgingGalleryApi} from './lodging-environment-gallery';
import {all, bucket, db, first, noCache} from './maintenance';
import {isRegionalRequest} from './regional-access';

export const lodgingGalleryApi = createLodgingGalleryApi({getOperator, operatorGuard, recheckOperator, all, bucket, db, first, noCache, isRegionalRequest});
