export function caretakerPhotoPath(assetId: unknown): string | null {
  return typeof assetId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(assetId)
    ? '/api/people/photos/' + assetId : null;
}
