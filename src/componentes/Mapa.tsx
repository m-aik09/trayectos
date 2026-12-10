import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Punto } from '../lib/geo';

export interface MarcadorMapa {
  id: number;
  punto: Punto;
  numero: number;
  /** Clase de color: estado-pendiente, estado-entregado… */
  clase: string;
  /** Ubicación aproximada: se dibuja con borde punteado. */
  aproximado?: boolean;
  seleccionado?: boolean;
}

interface Props {
  marcadores: MarcadorMapa[];
  origen?: Punto | null;
  /** Recorrido a dibujar (en orden). */
  linea?: Punto[];
  arrastrables?: boolean;
  alArrastrar?: (id: number, punto: Punto) => void;
  alTocarMarcador?: (id: number) => void;
  alTocarMapa?: (punto: Punto) => void;
  /** Cambiar este valor vuelve a encuadrar el mapa en los marcadores. */
  encuadre?: string | number;
  miUbicacion?: Punto | null;
  className?: string;
}

const VALLE_DE_ABURRA: L.LatLngTuple = [6.2, -75.58];

export default function Mapa(props: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capa = useRef<L.LayerGroup | null>(null);
  // Los manejadores cambian en cada render: se guardan en una ref para no recrear el mapa.
  const manejadores = useRef(props);
  manejadores.current = props;

  useEffect(() => {
    const m = L.map(contenedor.current!, { zoomControl: true, attributionControl: true }).setView(VALLE_DE_ABURRA, 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => manejadores.current.alTocarMapa?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    capa.current = L.layerGroup().addTo(m);
    mapa.current = m;
    // Si el contenedor cambia de tamaño (p. ej. al rotar el celular), el mapa se ajusta.
    const observador = new ResizeObserver(() => m.invalidateSize());
    observador.observe(contenedor.current!);
    return () => {
      observador.disconnect();
      m.remove();
      mapa.current = null;
    };
  }, []);

  // Dibuja marcadores, origen y recorrido.
  useEffect(() => {
    const grupo = capa.current;
    if (!grupo) return;
    grupo.clearLayers();

    if (props.linea && props.linea.length > 1) {
      L.polyline(
        props.linea.map((p) => [p.lat, p.lng] as L.LatLngTuple),
        { color: '#0f766e', weight: 3, opacity: 0.6, dashArray: '6 6' },
      ).addTo(grupo);
    }

    for (const mk of props.marcadores) {
      const icono = L.divIcon({
        className: '',
        html: `<div class="marcador ${mk.clase}${mk.aproximado ? ' marcador-aprox' : ''}${mk.seleccionado ? ' marcador-sel' : ''}">${mk.numero}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const marcador = L.marker([mk.punto.lat, mk.punto.lng], {
        icon: icono,
        draggable: Boolean(props.arrastrables),
        zIndexOffset: mk.seleccionado ? 1000 : 0,
      }).addTo(grupo);
      marcador.on('click', () => manejadores.current.alTocarMarcador?.(mk.id));
      marcador.on('dragend', () => {
        const ll = marcador.getLatLng();
        manejadores.current.alArrastrar?.(mk.id, { lat: ll.lat, lng: ll.lng });
      });
    }

    if (props.origen) {
      L.marker([props.origen.lat, props.origen.lng], {
        icon: L.divIcon({ className: '', html: '<div class="marcador-origen">🏁</div>', iconSize: [32, 32], iconAnchor: [16, 16] }),
        interactive: false,
      }).addTo(grupo);
    }
    if (props.miUbicacion) {
      L.circleMarker([props.miUbicacion.lat, props.miUbicacion.lng], {
        radius: 8,
        color: '#fff',
        weight: 3,
        fillColor: '#2563eb',
        fillOpacity: 1,
      }).addTo(grupo);
    }
  }, [props.marcadores, props.origen, props.linea, props.arrastrables, props.miUbicacion]);

  // Encuadre: muestra todos los puntos.
  useEffect(() => {
    const m = mapa.current;
    if (!m) return;
    const puntos: L.LatLngTuple[] = props.marcadores.map((mk) => [mk.punto.lat, mk.punto.lng]);
    if (props.origen) puntos.push([props.origen.lat, props.origen.lng]);
    if (puntos.length === 1) m.setView(puntos[0], 16);
    else if (puntos.length > 1) m.fitBounds(L.latLngBounds(puntos), { padding: [40, 40], maxZoom: 17 });
    // Solo al cambiar `encuadre`: no se reencuadra cada vez que cambia un marcador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.encuadre]);

  // Al conocer "mi ubicación", el mapa se centra ahí.
  useEffect(() => {
    if (props.miUbicacion) mapa.current?.setView([props.miUbicacion.lat, props.miUbicacion.lng], 16);
  }, [props.miUbicacion]);

  return <div ref={contenedor} className={`mapa ${props.className ?? ''}`} />;
}
