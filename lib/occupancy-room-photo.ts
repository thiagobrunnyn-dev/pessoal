// Photos belong to a concrete room and to the current version of its property scope.
export const roomPhotoScope = `FROM occupancy_rooms r JOIN properties p
  ON p.id=r.property_id AND p.owner_id=r.owner_id AND p.archived_at IS NULL
  AND p.state_code IS r.state_code AND p.worksite_id IS r.worksite_id
  AND r.scope_version=COALESCE((SELECT version FROM occupancy_property_scopes WHERE property_id=p.id),0)
  LEFT JOIN occupancy_room_photos a ON a.room_id=r.id AND a.property_id=r.property_id
  AND a.owner_id=r.owner_id AND a.scope_version=r.scope_version AND a.state_code IS r.state_code AND a.worksite_id IS r.worksite_id`;
export function roomPhotoUpdate(guardSql:string){
  return `INSERT INTO occupancy_room_photos(room_id,property_id,owner_id,state_code,worksite_id,scope_version,asset_id,object_key,content_type,updated_at,actor_user_id)
    SELECT r.id,r.property_id,r.owner_id,r.state_code,r.worksite_id,r.scope_version,?,?,?,?,?
    ${roomPhotoScope} WHERE r.id=? AND r.property_id=? AND r.owner_id=? AND r.revision=? AND p.revision=? AND a.asset_id IS ? AND ${guardSql}
    ON CONFLICT(room_id) DO UPDATE SET asset_id=excluded.asset_id,object_key=excluded.object_key,content_type=excluded.content_type,updated_at=excluded.updated_at,actor_user_id=excluded.actor_user_id
    WHERE occupancy_room_photos.asset_id IS NOT excluded.asset_id AND occupancy_room_photos.property_id=excluded.property_id
    AND occupancy_room_photos.owner_id=excluded.owner_id AND occupancy_room_photos.state_code IS excluded.state_code
    AND occupancy_room_photos.worksite_id IS excluded.worksite_id AND occupancy_room_photos.scope_version=excluded.scope_version`;
}
