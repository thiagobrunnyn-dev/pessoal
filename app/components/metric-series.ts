import {belemToday, DASHBOARD_TIMEZONE} from '../../lib/dashboard-period';

const localDate = new Intl.DateTimeFormat('en-CA', {
  timeZone:DASHBOARD_TIMEZONE, year:'numeric', month:'2-digit', day:'2-digit',
});
const dayMs = 86400000;
const dayCount = 30;
const monthCount = 12;
const monthNumber = (day:string) => Number(day.slice(0,4))*12 + Number(day.slice(5,7));
const dateOnly = /^\d{4}-\d{2}-\d{2}$/;
const instant = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/;

function validDate(value:string) {
  if (!dateOnly.test(value)) return false;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10) === value;
}

// Date-only values already mean a local calendar day. Never guess a timezone
// for an instant, or normalize 31 February to March.
function localDay(value:unknown) {
  if (typeof value !== 'string') return;
  if (validDate(value)) return value;
  const match = instant.exec(value);
  if (!match || !validDate(match[1])) return;
  const stamp = Date.parse(value);
  if (Number.isFinite(stamp)) {
    const parts = Object.fromEntries(localDate.formatToParts(stamp).map(p => [p.type,p.value]));
    return parts.year+'-'+parts.month+'-'+parts.day;
  }
}

type Match<T> = (row:T) => boolean;

/** A selectable registration window. Count each row in both resolutions, so a
 * change of period never changes the totals or the classification of a row. */
export function registrationWindow<T>(rows:readonly T[], dateOf:(row:T)=>unknown, monthly?:boolean, today=belemToday()) {
  const last = Date.parse(today);
  const lastMonth = monthNumber(today);
  const items:{row:T; day:number; month:number}[]=[];
  let missing=0;
  for(const row of rows) {
    const day=localDay(dateOf(row));
    if(!day){missing++; continue;}
    if(day>today)continue;
    const month=monthCount-1-(lastMonth-monthNumber(day));
    if(month>=0) items.push({row,month,day:dayCount-1-(last-Date.parse(day))/dayMs});
  }
  const byMonth=monthly??!items.some(item=>item.day>=0);
  const length=byMonth?monthCount:dayCount;
  const start=new Date(last);
  const dates=Array.from({length},(_,i)=>{
    const offset=i-length+1;
    if(!byMonth)return new Date(last+offset*dayMs).toISOString().slice(0,10).split('-').reverse().join('/');
    const date=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+offset,1));
    return ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][date.getUTCMonth()]+'/'+String(date.getUTCFullYear()).slice(-2);
  });
  function values(weight:(row:T)=>number) {
    const counts=Array<number>(length).fill(0);
    for(const item of items) {
      const index=byMonth?item.month:item.day;
      if(index>=0)counts[index]+=weight(item.row);
    }
    return counts;
  }
  return {today,dates,byMonth,missing,values,series:(matches:Match<T>)=>values(row=>matches(row)?1:0)};
}

/** All groups share a single window ending today in Belém. Use monthly
 * buckets only when the entire selection has no record in the last 30 days.
 * If any date is missing or invalid, the entire chart stays categorical. */
export function dailySeries<T>(rows:readonly T[], dateOf:(row:T)=>unknown, today=belemToday(), monthly?:boolean) {
  if (!rows.length || !validDate(today)) return;
  const window=registrationWindow(rows,dateOf,monthly,today);
  return window.missing ? undefined : window.series;
}

// Keep the number for the full selection. Only the sparkline is time limited.
export function datedParts<T>(rows:readonly T[], dateOf:(row:T)=>unknown, label:string, today?:string, monthly?:boolean) {
  const series = dailySeries(rows,dateOf,today,monthly);
  return {
    seriesLabel: series ? label : undefined,
    part: (matches:Match<T>) => ({value:rows.filter(matches).length, series:series?.(matches)}),
  };
}
