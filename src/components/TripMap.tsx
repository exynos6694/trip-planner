/** 구글 지도 엔진 (설정에서 '구글 지도'를 고르고 키를 넣었을 때) */
import { useEffect, useRef } from 'react';
import { Map, AdvancedMarker, useMap, ColorScheme, type MapMouseEvent } from '@vis.gl/react-google-maps';
import type { Trip } from '../types';
import { mapIdOf, toast, useApp, useMaps, useUI } from '../store';
import { placeDetails } from '../lib/google';
import { gAllow } from '../lib/gquota';
import type { LatLng } from '../lib/geo';
import { CATEGORY_META, dayColor, clsx } from '../lib/utils';
import { makePlace } from '../lib/trip';
import MapChrome, { useMapModel, type Segment } from './MapChrome';
import { useMedia } from '../hooks/useMedia';
import { Spinner } from './ui';

function Polylines({ segments }: { segments: Segment[] }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const lines = segments.map(
      (s) =>
        new google.maps.Polyline({
          map,
          path: s.path,
          strokeColor: s.color,
          strokeOpacity: s.dashed ? 0 : s.opacity,
          strokeWeight: 4,
          clickable: false,
          icons: s.dashed
            ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: s.opacity, strokeColor: s.color, scale: 3 }, offset: '0', repeat: '12px' }]
            : undefined,
        }),
    );
    return () => lines.forEach((l) => l.setMap(null));
  }, [map, segments]);
  return null;
}

function CameraController({ points, fitKey }: { points: LatLng[]; fitKey: string }) {
  const map = useMap();
  const focus = useUI((s) => s.focus);
  const fitN = useUI((s) => s.fitN);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  // 선택한 날이 바뀌거나 '전체 보기'를 누르면 장소에 맞춰 화면 조정
  useEffect(() => {
    if (!map) return;
    const pts = pointsRef.current;
    if (pts.length === 0) return;
    if (pts.length === 1) {
      map.panTo(pts[0]);
      map.setZoom(15);
      return;
    }
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    map.fitBounds(b, { top: 140, bottom: 60, left: 40, right: 60 });
  }, [map, fitKey, fitN]);

  useEffect(() => {
    if (!map || !focus) return;
    map.panTo({ lat: focus.lat, lng: focus.lng });
    if (focus.zoom && (map.getZoom() ?? 0) < focus.zoom) map.setZoom(focus.zoom);
  }, [map, focus]);
  return null;
}

function Pin({ label, color, active, dim, small }: { label: string; color: string; active?: boolean; dim?: boolean; small?: boolean }) {
  return (
    <div className={clsx('pin', active && 'active', dim && 'dim')} style={{ background: color, ...(small ? { width: 24, height: 24 } : {}) }}>
      <span style={small ? { fontSize: 11 } : undefined}>{label}</span>
    </div>
  );
}

export default function TripMap({ trip, className }: { trip: Trip; className?: string }) {
  const status = useMaps((s) => s.status);
  const settings = useApp((s) => s.settings);
  const { selectedDay, selectedPlaceId, preview, nearby, myLocation, set } = useUI();
  const prefersDark = useMedia('(prefers-color-scheme: dark)');
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
  const { segments, fitPoints, selected, fitKey } = useMapModel(trip);

  const onMapClick = async (ev: MapMouseEvent) => {
    const pid = ev.detail.placeId;
    if (pid) {
      ev.stop();
      const ll = ev.detail.latLng;
      if (!(await gAllow('details'))) {
        // 이번 달 장소 상세 한도에 닿음 → 위치만 미리보기
        if (ll) set({ preview: makePlace({ name: '지도에서 고른 위치', lat: ll.lat, lng: ll.lng, category: 'etc' }), selectedPlaceId: null });
        return;
      }
      try {
        const p = await placeDetails(pid);
        set({ preview: p, selectedPlaceId: null });
      } catch (e) {
        toast(`장소 정보를 가져오지 못했어요: ${(e as Error).message}`, 'error');
      }
    } else if (selected) {
      set({ preview: null, selectedPlaceId: null });
    }
  };

  const onContext = (ev: MapMouseEvent) => {
    const ll = ev.detail.latLng;
    if (!ll) return;
    set({
      preview: makePlace({ name: '지도에서 고른 위치', lat: ll.lat, lng: ll.lng, category: 'etc' }),
      selectedPlaceId: null,
    });
  };

  return (
    <div className={clsx('relative overflow-hidden', className)}>
      {status === 'loading' && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-slate-100 dark:bg-slate-900">
          <Spinner size={24} className="text-slate-400" />
        </div>
      )}
      <Map
        key={dark ? 'dark' : 'light'}
        mapId={mapIdOf(settings)}
        defaultCenter={{ lat: trip.destination.lat, lng: trip.destination.lng }}
        defaultZoom={12}
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl={false}
        clickableIcons
        colorScheme={dark ? ColorScheme.DARK : ColorScheme.LIGHT}
        onClick={onMapClick}
        onContextmenu={onContext}
        className="h-full w-full"
      >
        <CameraController points={fitPoints} fitKey={fitKey} />
        <Polylines segments={segments} />

        {trip.days.map((d, i) =>
          selectedDay != null && selectedDay !== i
            ? null
            : d.places.map((p, k) => (
                <AdvancedMarker
                  key={p.id}
                  position={{ lat: p.lat, lng: p.lng }}
                  title={`${i + 1}일차 ${k + 1}. ${p.name}`}
                  zIndex={selectedPlaceId === p.id ? 1000 : 100 - k}
                  onClick={() => set({ selectedPlaceId: p.id, preview: null })}
                >
                  <Pin label={String(k + 1)} color={dayColor(i)} active={selectedPlaceId === p.id} dim={p.visited} />
                </AdvancedMarker>
              )),
        )}

        {trip.wishlist.map((p) => (
          <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={`찜: ${p.name}`} onClick={() => set({ selectedPlaceId: p.id, preview: null })}>
            <Pin label="♥" color="#a19a8c" small active={selectedPlaceId === p.id} />
          </AdvancedMarker>
        ))}

        {nearby.map((p) => (
          <AdvancedMarker key={p.id} position={{ lat: p.lat, lng: p.lng }} title={p.name} zIndex={500} onClick={() => set({ preview: p })}>
            <div
              className={clsx('grid h-7 w-7 place-items-center rounded-full border-2 border-white text-sm shadow-md transition', preview?.id === p.id ? 'scale-125' : '')}
              style={{ background: CATEGORY_META[p.category].color }}
            >
              {CATEGORY_META[p.category].emoji}
            </div>
          </AdvancedMarker>
        ))}

        {preview && !nearby.some((n) => n.id === preview.id) && (
          <AdvancedMarker position={{ lat: preview.lat, lng: preview.lng }} zIndex={2000}>
            <Pin label="+" color="#ef4444" active />
          </AdvancedMarker>
        )}

        {myLocation && (
          <AdvancedMarker position={myLocation} zIndex={3000}>
            <div className="my-loc" />
          </AdvancedMarker>
        )}
      </Map>
      <MapChrome trip={trip} selected={selected} />
    </div>
  );
}
