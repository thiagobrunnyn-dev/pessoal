export type Point = {latitude:number; longitude:number};
export function validPoint(value:unknown):value is Point {
 const p=value as Point|null;
 return !!p&&typeof p.latitude==='number'&&Number.isFinite(p.latitude)&&Math.abs(p.latitude)<=90&&typeof p.longitude==='number'&&Number.isFinite(p.longitude)&&Math.abs(p.longitude)<=180;
}
export function distanceMetres(a:Point,b:Point){
 const rad=Math.PI/180,lat=(b.latitude-a.latitude)*rad,lon=(b.longitude-a.longitude)*rad;
 const h=Math.sin(lat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(lon/2)**2;
 return 6371000*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
// Input must be the already-authorized list, after the text/state filters.
// Never fetch, persist, or infer coordinates from addresses.
export function nearbyProperties<T extends {latitude?:unknown;longitude?:unknown}>(rows:T[],point:Point,radiusMetres:number){
 if(!validPoint(point)||!Number.isFinite(radiusMetres)||radiusMetres<0)return [];
 return rows.filter(validPoint).map(row=>({row,distance:distanceMetres(point,row as T&Point)})).filter(x=>x.distance<=radiusMetres).sort((a,b)=>a.distance-b.distance);
}
