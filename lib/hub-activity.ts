import {addDays, all} from './maintenance';
import {maintenanceEvidenceSql} from './maintenance-evidence';
import {hubRequestPredicate} from './hub-requests';
import {operationPropertyPredicate} from './operation-filters';
import type {OperationFilters} from './operation-filter-values';

export type HubActivityDay = {date: string; air: number; cleaning: number; orders: number; requests: number; reports: number};

/** Count each event on its operational date. Keep days without activity out of the payload. */
export async function hubActivity(owner: string, filters: OperationFilters, today: string): Promise<HubActivityDay[]> {
  const start = addDays(today, -364);
  const scope = operationPropertyPredicate(filters);
  const requests = hubRequestPredicate(filters);
  // Intake timestamps are UTC instants. Belém is UTC−03 throughout the reporting window.
  const receivedDay = "date(r.received_at,'-3 hours')";
  const args = [owner, start, today, ...scope.args];
  // As in the historical maintenance total, a property link is needed only for an active filter.
  const airScope = Object.values(filters).some(Boolean)
    ? `EXISTS (SELECT 1 FROM equipment e JOIN properties p ON p.id=e.property_id AND p.owner_id=e.owner_id
         WHERE e.id=m.equipment_id AND e.owner_id=m.owner_id AND ${scope.sql})`
    : '1';

  return all(`SELECT day AS date, sum(air) AS air, sum(cleaning) AS cleaning, sum(orders) AS orders,
      sum(requests) AS requests, sum(reports) AS reports
    FROM (
      SELECT m.service_date AS day, count(*) AS air, 0 AS cleaning, 0 AS orders, 0 AS requests, 0 AS reports
      FROM maintenance m
      WHERE m.owner_id=? AND m.service_date BETWEEN ? AND ? AND m.is_test=0
        AND m.completion_status='completed' AND ${maintenanceEvidenceSql('m')} AND ${airScope}
      GROUP BY m.service_date
      UNION ALL
      SELECT c.service_date, 0, count(*), 0, 0, 0
      FROM cleaning_records c JOIN cleaning_locations l ON l.id=c.location_id AND l.owner_id=c.owner_id
      JOIN properties p ON p.id=l.property_id AND p.owner_id=l.owner_id
      WHERE c.owner_id=? AND c.service_date BETWEEN ? AND ? AND c.is_test=0
        AND c.completion_status='completed' AND c.evidence_status<>'pending' AND ${scope.sql}
      GROUP BY c.service_date
      UNION ALL
      SELECT w.opened_on, 0, 0, count(*), 0, 0
      FROM work_orders w JOIN properties p ON p.id=w.property_id AND p.owner_id=w.owner_id
      WHERE w.owner_id=? AND w.opened_on BETWEEN ? AND ? AND ${scope.sql}
      GROUP BY w.opened_on
      UNION ALL
      SELECT ${receivedDay}, 0, 0, 0, count(*), 0
      FROM request_intakes r
      WHERE r.owner_id=? AND ${receivedDay} BETWEEN ? AND ? AND ${requests.sql}
      GROUP BY ${receivedDay}
      UNION ALL
      SELECT s.performed_on, 0, 0, 0, 0, count(*)
      FROM property_services s JOIN properties p ON p.id=s.property_id AND p.owner_id=s.owner_id
      WHERE s.owner_id=? AND s.performed_on BETWEEN ? AND ? AND s.archived_at IS NULL AND p.archived_at IS NULL
        AND p.state_code IS s.state_code AND p.worksite_id IS s.worksite_id
        AND COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)=s.scope_version
        AND ${scope.sql}
      GROUP BY s.performed_on
    ) WHERE date(day,'+0 days')=day GROUP BY day ORDER BY day`,
    ...args, ...args, ...args, owner, start, today, ...requests.args, ...args);
}
