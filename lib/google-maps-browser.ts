// SDK insertion is only invoked in the authenticated /mapa/editor frame after its consent button.
export type MapPoint = {latitude: number; longitude: number; accuracy_m?: number | null};
type LatLng = {lat(): number; lng(): number};
type Pixel = {x: number; y: number};
type Listener = {remove(): void};
type GoogleMap = {addListener(name: string, handler: (e: {latLng?: LatLng}) => void): Listener; setCenter(p: LatLng | {lat: number; lng: number}): void; setZoom(zoom: number): void; getCenter(): LatLng | undefined};
type Overlay = {
  setMap(map: GoogleMap | null): void;
  getPanes(): {overlayMouseTarget: HTMLElement} | null;
  getProjection(): {fromLatLngToDivPixel(p: LatLng): Pixel | null; fromLatLngToContainerPixel(p: LatLng): Pixel | null; fromContainerPixelToLatLng(p: Pixel): LatLng | null};
};
type Maps = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  LatLng: new (lat: number, lng: number) => LatLng;
  Point: new (x: number, y: number) => Pixel;
  OverlayView: {new (): Overlay; preventMapHitsAndGesturesFrom(element: HTMLElement): void};
  event: {clearInstanceListeners(instance: unknown): void};
};
type MapsWindow = Window & {google?: {maps?: Maps}; __mblGoogleReady?: () => void; gm_authFailure?: () => void};
let sdk: Promise<Maps> | null = null;
const authListeners = new Set<(message: string) => void>();
let authError = '';
// Console local do editor. Nunca registrar o evento, endereço do script, chave ou ponto.
const sdkCodes = new Set(['RefererNotAllowedMapError','ApiNotActivatedMapError','ApiTargetBlockedMapError',
  'BillingNotEnabledMapError','InvalidKeyMapError','OverQuotaMapError','MissingKeyMapError','ExpiredKeyMapError',
  'ProjectDeniedMapError','DeletedApiProjectMapError','InvalidClientIdMapError','RefererDeniedMapError',
  'NoApiKeys','InvalidKey','RetiredVersion','InvalidVersion','ApiProjectMapError',
  'TOSViolationMapError','ClientIdLooksLikeKey','InvalidChannel','InvalidClientId','InvalidSignature']);
function diagnostic(text: string) {
  const match = /Google Maps JavaScript API (error|warning):\s*(?:([A-Za-z]+)\b)?/i.exec(text);
  if (!match) return null;
  if (match[2] && sdkCodes.has(match[2])) return match[2];
  return match[1].toLowerCase() === 'warning' ? 'unknown_sdk_warning' : 'unknown_sdk_error';
}
export function observeMapsErrors() {
  // Somente no iframe após consentimento. A API pode usar console sem disparar ErrorEvent.
  if (window.parent === window) return () => {};
  const sink = window.console;
  const warn = sink.warn;
  const wrap = (channel: 'error'|'warn') => {
    const original = sink[channel];
    const handler = (...args: unknown[]) => {
      const text = args.map(arg => typeof arg === 'string' ? arg : arg instanceof Error ? arg.message : '').join(' ');
      const code = diagnostic(text.replace(/%[scoOdif]/g,''));
      if (code) original.call(sink,'[Mobíliza Maps]', 'console.' + channel, code);
      else original.apply(sink,args);
    };
    try {sink[channel] = handler;} catch {return () => {};}
    return () => {if (sink[channel] === handler) sink[channel] = original;};
  };
  const undoError = wrap('error'), undoWarn = wrap('warn');
  const onError = (event: ErrorEvent) => {
    const code = diagnostic(event.message || '');
    if (code) warn.call(sink,'[Mobíliza Maps]', 'window.error', code);
  };
  window.addEventListener('error', onError);
  return () => {window.removeEventListener('error', onError); undoError(); undoWarn();};
}
export const validMapPoint = (value: unknown): value is MapPoint => {
  if (!value || typeof value !== 'object') return false;
  const p = value as MapPoint;
  return Number.isFinite(p.latitude) && Math.abs(p.latitude) <= 90 && Number.isFinite(p.longitude) && Math.abs(p.longitude) <= 180 &&
    (p.accuracy_m === undefined || p.accuracy_m === null || Number.isFinite(p.accuracy_m) && p.accuracy_m >= 0);
};
export function listenForMapsAuthFailure(callback: (message: string) => void) {
  authListeners.add(callback);
  if (authError) callback(authError);
  return () => {authListeners.delete(callback);};
}
export function loadGoogleMaps(browserKey: string): Promise<Maps> {
  if (authError) return Promise.reject(new Error(authError));
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    const target = window as MapsWindow;
    const script = document.createElement('script');
    let failed = false;
    const fail = (message: string, code: 'gm_authFailure'|'timeout'|'script_error'|'incomplete_sdk') => {
      if (failed) return;
      failed = true;
      console.warn('[Mobíliza Maps]', code);
      window.clearTimeout(timer);
      script.remove();
      if (code === 'gm_authFailure') {
        authError = message;
        for (const callback of authListeners) callback(message);
      }
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => fail('O Google Maps demorou para responder. Verifique a conexão ou use o OpenStreetMap.', 'timeout'), 15000);
    target.gm_authFailure = () => fail('O Google recusou o mapa. Peça ao ADM que confira a chave, a Maps JavaScript API e a autorização de ' +
      window.location.origin + ' no Google Cloud. Você pode usar o OpenStreetMap.', 'gm_authFailure');
    target.__mblGoogleReady = () => {
      window.clearTimeout(timer);
      if (failed) return;
      const maps = target.google?.maps;
      if (!maps?.Map || !maps.OverlayView) {fail('O Google Maps não iniciou. Tente novamente ou use o OpenStreetMap.', 'incomplete_sdk'); return;}
      resolve(maps);
    };
    const url = new URL('https://maps.googleapis.com/maps/api/js');
    url.search = new URLSearchParams({key: browserKey, loading: 'async', callback: '__mblGoogleReady',
      v: 'quarterly', language: 'pt-BR', region: 'BR', auth_referrer_policy: 'origin'}).toString();
    script.async = true;
    script.referrerPolicy = 'origin';
    script.nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce || '';
    script.onerror = () => fail('O Google Maps não carregou. Confira a conexão ou use o OpenStreetMap.', 'script_error');
    script.src = url.toString();
    // URL, response and key are not logged, persisted or put into React props/storage.
    document.head.appendChild(script);
  });
  const current = sdk;
  void current.catch(() => {
    if (sdk === current && !authError) sdk = null;
  });
  return current;
}
export function createGooglePointMap(maps: Maps, container: HTMLElement, initial: MapPoint | null, onSelect: (point: MapPoint) => void) {
  const map = new maps.Map(container, {
    center: initial ? {lat: initial.latitude, lng: initial.longitude} : {lat: -14.235, lng: -51.9253},
    zoom: initial ? 16 : 4, mapTypeId: 'roadmap', renderingType: 'RASTER',
    mapTypeControl: false, streetViewControl: false, fullscreenControl: false,
    clickableIcons: false, keyboardShortcuts: true,
  });
  class Pin extends maps.OverlayView {
    position: LatLng | null = null;
    button = document.createElement('button');
    drag: null | {id: number; clientX: number; clientY: number; pixel: Pixel} = null;
    constructor() {
      super();
      this.button.type = 'button';
      this.button.className = 'google-property-pin';
      this.button.setAttribute('aria-label', 'Ponto do imóvel: arraste ou use as setas para ajustar');
      const dot = document.createElement('span'); dot.setAttribute('aria-hidden', 'true'); this.button.appendChild(dot);
      maps.OverlayView.preventMapHitsAndGesturesFrom(this.button);
      this.button.addEventListener('pointerdown', this.down);
      this.button.addEventListener('pointermove', this.move);
      this.button.addEventListener('pointerup', this.up);
      this.button.addEventListener('pointercancel', this.up);
      this.button.addEventListener('keydown', this.key);
      this.setMap(map);
    }
    onAdd() {this.getPanes()?.overlayMouseTarget.appendChild(this.button);}
    draw() {
      const p = this.position && this.getProjection().fromLatLngToDivPixel(this.position);
      this.button.style.display = p ? 'grid' : 'none';
      if (p) {this.button.style.left = `${p.x}px`; this.button.style.top = `${p.y}px`;}
    }
    onRemove() {
      this.button.removeEventListener('pointerdown', this.down);
      this.button.removeEventListener('pointermove', this.move);
      this.button.removeEventListener('pointerup', this.up);
      this.button.removeEventListener('pointercancel', this.up);
      this.button.removeEventListener('keydown', this.key);
      this.button.remove(); this.drag = null;
    }
    down = (event: PointerEvent) => {
      if (!this.position || event.button !== 0) return;
      const pixel = this.getProjection().fromLatLngToContainerPixel(this.position);
      if (!pixel) return;
      event.preventDefault();
      this.drag = {id: event.pointerId, clientX: event.clientX, clientY: event.clientY, pixel};
      this.button.setPointerCapture(event.pointerId);
    };
    move = (event: PointerEvent) => {
      if (!this.drag || this.drag.id !== event.pointerId) return;
      event.preventDefault();
      const p = this.getProjection().fromContainerPixelToLatLng(new maps.Point(
        this.drag.pixel.x + event.clientX - this.drag.clientX, this.drag.pixel.y + event.clientY - this.drag.clientY,
      ));
      if (p) select(p.lat(), p.lng(), null);
    };
    up = (event: PointerEvent) => {
      if (!this.drag || this.drag.id !== event.pointerId) return;
      this.drag = null;
      if (this.button.hasPointerCapture(event.pointerId)) this.button.releasePointerCapture(event.pointerId);
    };
    key = (event: KeyboardEvent) => {
      if (!this.position || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const p = this.getProjection().fromLatLngToContainerPixel(this.position); if (!p) return;
      const step = event.shiftKey ? 20 : 5;
      const next = this.getProjection().fromContainerPixelToLatLng(new maps.Point(
        p.x + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0),
        p.y + (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0),
      ));
      if (next) select(next.lat(), next.lng(), null);
    };
  }
  const pin = new Pin();
  function select(latitude: number, longitude: number, accuracy_m: number | null = null) {
    const point = {latitude, longitude: ((longitude + 180) % 360 + 360) % 360 - 180, accuracy_m};
    if (!validMapPoint(point)) return;
    pin.position = new maps.LatLng(point.latitude, point.longitude);
    if (pin.getPanes()) pin.draw();
    onSelect(point);
  }
  const click = map.addListener('click', event => {if (event.latLng) select(event.latLng.lat(), event.latLng.lng());});
  if (initial) {
    pin.position = new maps.LatLng(initial.latitude, initial.longitude);
    if (pin.getPanes()) pin.draw();
  }
  return {
    setPoint(point: MapPoint) {
      select(point.latitude, point.longitude, point.accuracy_m ?? null);
      map.setCenter({lat: point.latitude, lng: point.longitude}); map.setZoom(17);
    },
    markCenter() {const center = map.getCenter(); if (center) select(center.lat(), center.lng());},
    destroy() {click.remove(); pin.setMap(null); maps.event.clearInstanceListeners(map); container.replaceChildren();},
  };
}
