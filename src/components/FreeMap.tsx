/** 무료 지도 엔진: MapLibre + OpenFreeMap (키·가입·결제 없음, OpenStreetMap 데이터) */
import { useEffect, useRef, useState } from 'react';
import { addProtocol, AttributionControl, LngLatBounds, Map as MLMap, Marker, setWorkerUrl, type GeoJSONSource, type MapGeoJSONFeature } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { WifiOff } from 'lucide-react';
import type { Place, Trip } from '../types';
import { useApp, useUI } from '../store';
import { CATEGORY_META, dayColor, clsx } from '../lib/utils';
import { makePlace } from '../lib/trip';
import { categoryFromTileClass, placeFromTilePoi, reverseName } from '../lib/osm';
import { OFFLINE_PROTOCOL, OFM_STYLES, offlineProtocol, offlineTransform } from '../lib/offlineMap';
import { useMedia } from '../hooks/useMedia';
import MapChrome, { useMapModel, type Segment } from './MapChrome';
import { Spinner } from './ui';

setWorkerUrl(workerUrl);
// 지도 자원을 기기에 담아 두고 오프라인에서도 꺼내 쓴다 (lib/offlineMap)
addProtocol(OFFLINE_PROTOCOL, offlineProtocol);

const STYLE = OFM_STYLES;

/** 밝은 지도의 바탕색을 종이 톤으로 차분하게 (경로 색이 더 잘 보이게) */
const PAPER: Record<string, string> = {
  background: '#f3f0e9',
  park: '#dde3cf',
  landcover_wood: '#d6dec7',
  landcover_grass: '#dfe5d2',
  landuse_pitch: '#e3e6d6',
  landuse_track: '#e3e6d6',
  landuse_cemetery: '#e1e3d3',
  landuse_hospital: '#efe3df',
  landuse_school: '#ece9dc',
  water: '#bfd0da',
  landcover_sand: '#efe8d4',
  aeroway_fill: '#e7e3da',
  building: '#e4dfd5',
};
const paperTone = (map: MLMap) => {
  for (const l of map.getStyle().layers ?? []) {
    const c = PAPER[l.id];
    if (!c) continue;
    try {
      map.setPaintProperty(l.id, l.type === 'background' ? 'background-color' : 'fill-color', c);
    } catch {
      /* 스타일이 바뀌어 없는 레이어면 무시 */
    }
  }
};

const FONT = "'Wanted Sans Variable', 'Pretendard', 'Apple SD Gothic Neo', 'Noto Sans KR', 'Hiragino Sans', 'Malgun Gothic', sans-serif";
const PAD = { top: 150, bottom: 70, left: 50, right: 70 };

/** 지명·장소 이름을 한국어 우선으로 (없으면 현지 이름) */
const koreanLabels = (map: MLMap) => {
  for (const l of map.getStyle().layers ?? []) {
    if (l.type !== 'symbol') continue;
    const tf = map.getLayoutProperty(l.id, 'text-field');
    if (tf == null || !JSON.stringify(tf).includes('name')) continue;
    map.setLayoutProperty(l.id, 'text-field', ['coalesce', ['get', 'name:ko'], ['get', 'name']]);
  }
};

const addRouteLayers = (map: MLMap) => {
  if (map.getSource('routes')) return;
  map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  // 길 이름 등 글자 아래에 깔리도록 첫 symbol 레이어 앞에 넣는다
  const before = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
  const solid = ['==', ['get', 'dashed'], false] as const;
  map.addLayer(
    { id: 'routes-casing', type: 'line', source: 'routes', filter: solid as never, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 7.5, 'line-opacity': 0.85 } },
    before,
  );
  map.addLayer(
    { id: 'routes-solid', type: 'line', source: 'routes', filter: solid as never, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 4.5, 'line-opacity': 0.92 } },
    before,
  );
  map.addLayer(
    { id: 'routes-dashed', type: 'line', source: 'routes', filter: ['==', ['get', 'dashed'], true] as never, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5, 'line-opacity': 0.9, 'line-dasharray': [1.6, 1.4] } },
    before,
  );
};

const toGeoJSON = (segs: Segment[]) => ({
  type: 'FeatureCollection' as const,
  features: segs.map((s) => ({
    type: 'Feature' as const,
    properties: { color: s.color, dashed: s.dashed },
    geometry: { type: 'LineString' as const, coordinates: s.path.map((p) => [p.lng, p.lat]) },
  })),
});

const pinEl = (label: string, color: string, o: { active?: boolean; dim?: boolean; small?: boolean; title?: string } = {}) => {
  const el = document.createElement('div');
  el.className = clsx('pin', o.active && 'active', o.dim && 'dim');
  el.style.background = color;
  el.style.cursor = 'pointer';
  if (o.small) Object.assign(el.style, { width: '24px', height: '24px' });
  if (o.title) el.title = o.title;
  const s = document.createElement('span');
  s.textContent = label;
  if (o.small) s.style.fontSize = '11px';
  el.appendChild(s);
  // 핀 끝이 좌표를 가리키도록 감싼다 (회전된 핀은 아래쪽 꼭짓점이 좌표)
  const wrap = document.createElement('div');
  wrap.style.paddingBottom = o.small ? '4px' : '6px';
  wrap.appendChild(el);
  return wrap;
};

const dotEl = (emoji: string, color: string, active: boolean, title: string) => {
  const el = document.createElement('div');
  el.className = clsx('grid h-7 w-7 cursor-pointer place-items-center rounded-full border-2 border-white text-sm shadow-md transition', active && 'scale-125');
  el.style.background = color;
  el.textContent = emoji;
  el.title = title;
  return el;
};

export default function FreeMap({ trip, className, notice }: { trip: Trip; className?: string; notice?: React.ReactNode }) {
  const theme = useApp((s) => s.settings.theme);
  const prefersDark = useMedia('(prefers-color-scheme: dark)');
  const dark = theme === 'dark' || (theme === 'system' && prefersDark);
  const { selectedDay, selectedPlaceId, preview, nearby, myLocation, focus, fitN, set } = useUI();
  const { segments, fitPoints, selected, fitKey } = useMapModel(trip);

  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const styleRef = useRef('');
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const markerClickAt = useRef(0);
  const customAt = useRef(0);

  const padFor = (el: HTMLElement) => {
    // 화면이 아주 작으면 여백을 줄인다
    const k = el.clientWidth < 420 || el.clientHeight < 420 ? 0.5 : 1;
    return { top: PAD.top * k + 20, bottom: PAD.bottom * k, left: PAD.left * k, right: PAD.right * k };
  };

  const fit = (map: MLMap, pts: { lat: number; lng: number }[]) => {
    if (!pts.length) return;
    if (pts.length === 1) return map.easeTo({ center: [pts[0].lng, pts[0].lat], zoom: Math.max(map.getZoom(), 14.5), duration: 500 });
    const b = new LngLatBounds();
    pts.forEach((p) => b.extend([p.lng, p.lat]));
    map.fitBounds(b, { padding: padFor(map.getContainer()), maxZoom: 15.5, duration: 600 });
  };

  const fitRef = useRef(fitPoints);
  fitRef.current = fitPoints;
  const fittedMap = useRef<MLMap | null>(null);

  /* ---------- 지도 만들기 ---------- */
  useEffect(() => {
    const style = dark ? STYLE.dark : STYLE.light;
    styleRef.current = style;
    // 첫 화면은 생성 옵션으로 바로 맞춘다 (개발 모드의 이중 마운트에도 안전)
    const pts = fitRef.current;
    const initial =
      pts.length >= 2
        ? {
            bounds: pts.reduce((b, p) => b.extend([p.lng, p.lat]), new LngLatBounds()),
            fitBoundsOptions: { padding: padFor(box.current!), maxZoom: 15.5 },
          }
        : { center: [pts[0]?.lng ?? trip.destination.lng, pts[0]?.lat ?? trip.destination.lat] as [number, number], zoom: pts.length ? 14.5 : 12 };
    const map = new MLMap({
      container: box.current!,
      style,
      transformRequest: offlineTransform,
      ...initial,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      localIdeographFontFamily: FONT,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map?: MLMap }).__map = map;

    map.on('style.load', () => {
      koreanLabels(map);
      if (!document.documentElement.classList.contains('dark')) paperTone(map);
      addRouteLayers(map);
      setFailed(false);
      setReady(true);
    });
    // 출처 표기는 접어 둔다 (ⓘ 누르면 펼쳐짐)
    map.once('load', () => {
      const a = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
      a?.classList.remove('maplibregl-compact-show');
      a?.removeAttribute('open');
    });
    map.on('error', (e) => {
      if (!map.isStyleLoaded() && /fetch|network|load/i.test(String(e.error?.message))) setFailed(true);
    });

    /* POI 클릭 → 장소 미리보기 */
    const poiLayers = () => (map.getStyle().layers ?? []).filter((l) => 'source-layer' in l && l['source-layer'] === 'poi').map((l) => l.id);
    map.on('click', (e) => {
      if (Date.now() - markerClickAt.current < 400) return;
      const layers = poiLayers();
      const f: MapGeoJSONFeature | undefined = layers.length
        ? map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers }).find((x) => x.properties?.name)
        : undefined;
      if (f && f.geometry.type === 'Point') {
        const [lng, lat] = f.geometry.coordinates as [number, number];
        const local = String(f.properties.name);
        const name = String(f.properties['name:ko'] || local);
        const category = categoryFromTileClass(f.properties.class as string, f.properties.subclass as string);
        const base = makePlace({ name, lat, lng, category });
        set({ preview: base, selectedPlaceId: null });
        void placeFromTilePoi(local, { lat, lng }, category).then((p) => {
          if (useUI.getState().preview?.id !== base.id) return;
          set({ preview: { ...p, id: base.id, name: p.name === local ? name : p.name } });
        });
        return;
      }
      const s = useUI.getState();
      if (s.preview || s.selectedPlaceId) set({ preview: null, selectedPlaceId: null });
    });

    /* 우클릭·길게 누르기 → 그 위치를 장소로 */
    const pickHere = (lng: number, lat: number) => {
      if (Date.now() - customAt.current < 800) return;
      customAt.current = Date.now();
      const p = makePlace({ name: '지도에서 고른 위치', lat, lng, category: 'etc' });
      set({ preview: p, selectedPlaceId: null });
      void reverseName({ lat, lng }).then((r) => {
        if (!r || useUI.getState().preview?.id !== p.id) return;
        set({ preview: { ...p, name: r.name || p.name, address: r.address } });
      });
    };
    map.on('contextmenu', (e) => pickHere(e.lngLat.lng, e.lngLat.lat));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    const cancel = () => {
      clearTimeout(timer);
      start = null;
    };
    map.on('touchstart', (e) => {
      cancel();
      if (e.originalEvent.touches.length !== 1) return;
      start = { x: e.point.x, y: e.point.y };
      const ll = e.lngLat;
      timer = setTimeout(() => pickHere(ll.lng, ll.lat), 650);
    });
    map.on('touchmove', (e) => {
      if (start && Math.hypot(e.point.x - start.x, e.point.y - start.y) > 10) cancel();
    });
    map.on('touchend', cancel);
    map.on('touchcancel', cancel);
    map.on('dragstart', cancel);
    map.on('zoomstart', cancel);

    // POI 위에서는 손가락 커서
    map.on('mousemove', (e) => {
      const layers = poiLayers();
      const hit = layers.length && map.queryRenderedFeatures(e.point, { layers }).some((x) => x.properties?.name);
      map.getCanvas().style.cursor = hit ? 'pointer' : '';
    });

    return () => {
      cancel();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- 테마 바뀌면 스타일 교체 ---------- */
  useEffect(() => {
    const map = mapRef.current;
    const style = dark ? STYLE.dark : STYLE.light;
    if (!map || styleRef.current === style) return;
    styleRef.current = style;
    setReady(false);
    map.setStyle(style, { diff: false });
  }, [dark]);

  /* ---------- 경로 선 ---------- */
  useEffect(() => {
    const src = ready ? (mapRef.current?.getSource('routes') as GeoJSONSource | undefined) : undefined;
    src?.setData(toGeoJSON(segments));
  }, [segments, ready]);

  /* ---------- 마커 ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers: Marker[] = [];
    const add = (el: HTMLElement, p: { lat: number; lng: number }, onClick?: () => void, z = 0, anchor: 'bottom' | 'center' = 'bottom') => {
      if (onClick)
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          markerClickAt.current = Date.now();
          onClick();
        });
      const m = new Marker({ element: el, anchor }).setLngLat([p.lng, p.lat]).addTo(map);
      if (z) m.getElement().style.zIndex = String(z);
      markers.push(m);
    };
    trip.wishlist.forEach((p) =>
      add(pinEl('♥', '#a19a8c', { small: true, active: selectedPlaceId === p.id, title: `찜: ${p.name}` }), p, () => set({ selectedPlaceId: p.id, preview: null }), 1),
    );
    trip.days.forEach((d, i) => {
      if (selectedDay != null && selectedDay !== i) return;
      d.places.forEach((p: Place, k) =>
        add(
          pinEl(String(k + 1), dayColor(i), { active: selectedPlaceId === p.id, dim: p.visited, title: `${i + 1}일차 ${k + 1}. ${p.name}` }),
          p,
          () => set({ selectedPlaceId: p.id, preview: null }),
          selectedPlaceId === p.id ? 30 : 10,
        ),
      );
    });
    nearby.forEach((p) => {
      const c = CATEGORY_META[p.category];
      add(dotEl(c.emoji, c.color, preview?.id === p.id, p.name), p, () => set({ preview: p }), 20, 'center');
    });
    if (preview && !nearby.some((n) => n.id === preview.id)) add(pinEl('+', '#ef4444', { active: true }), preview, undefined, 40);
    if (myLocation) {
      const el = document.createElement('div');
      el.className = 'my-loc';
      add(el, myLocation, undefined, 50, 'center');
    }
    return () => markers.forEach((m) => m.remove());
  }, [trip.days, trip.wishlist, selectedDay, selectedPlaceId, preview, nearby, myLocation, set]);

  /* ---------- 카메라 ---------- */
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // 이 지도에서 처음이면 생성 옵션으로 이미 맞췄으니 건너뛴다
    if (fittedMap.current !== map) {
      fittedMap.current = map;
      return;
    }
    fit(map, fitRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, fitN]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.easeTo({ center: [focus.lng, focus.lat], zoom: focus.zoom ? Math.max(map.getZoom(), focus.zoom) : map.getZoom(), duration: 500 });
  }, [focus]);

  return (
    <div className={clsx('relative overflow-hidden', className)}>
      {/* maplibre CSS가 .maplibregl-map 에 position:relative 를 주므로 인라인으로 고정 */}
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      {!ready && !failed && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-slate-100 dark:bg-slate-900">
          <Spinner size={24} className="text-slate-400" />
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-slate-100 p-6 text-center dark:bg-slate-900">
          <div>
            <WifiOff className="mx-auto mb-2 text-slate-400" size={32} />
            <p className="font-semibold">지도를 불러오지 못했어요</p>
            <p className="mt-1 text-sm text-slate-500">인터넷 연결을 확인해 주세요. 일정·경비 기능은 그대로 쓸 수 있어요. 연결될 때 지도 오른쪽의 내려받기 버튼으로 저장해 두면 오프라인에서도 보여요.</p>
            <button className="btn-outline mt-3" onClick={() => location.reload()}>
              다시 시도
            </button>
          </div>
        </div>
      )}
      <MapChrome trip={trip} selected={selected} notice={notice} />
    </div>
  );
}
