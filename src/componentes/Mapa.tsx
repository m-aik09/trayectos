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
  /** Se soltó un marcador: `sobre` es la parada que quedó debajo, o null si cayó en otro lugar. */
  alSoltar?: (id: number, punto: Punto, sobre: number | null) => void;
  alTocarMarcador?: (id: number) => void;
  alTocarMapa?: (punto: Punto) => void;
  /** Cambiar este valor vuelve a encuadrar el mapa en los marcadores. */
  encuadre?: string | number;
  miUbicacion?: Punto | null;
  /** Al cambiar, el mapa se mueve para que el punto se vea por encima del panel de abajo. */
  mostrar?: Punto | null;
  className?: string;
}

/** Distancias en pantalla (px): soltar así de cerca de otro número cuenta como soltar encima… */
const SOBRE_OTRA = 26;
/** …y moverlo menos que esto es un toque con el dedo tembloroso, no un arrastre. */
const TOQUE = 10;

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

    const puestos: { id: number; marcador: L.Marker }[] = [];
    /** Parada que está debajo de la que se arrastra (la más cercana en pantalla). */
    const debajoDe = (arrastrado: L.Marker) => {
      const m = mapa.current!;
      const aqui = m.latLngToContainerPoint(arrastrado.getLatLng());
      let mejor: (typeof puestos)[number] | null = null;
      let menor = SOBRE_OTRA;
      for (const otro of puestos) {
        if (otro.marcador === arrastrado) continue;
        const d = aqui.distanceTo(m.latLngToContainerPoint(otro.marcador.getLatLng()));
        if (d <= menor) [mejor, menor] = [otro, d];
      }
      return mejor;
    };
    const resaltar = (destino: L.Marker | null) => {
      for (const { marcador } of puestos) {
        marcador.getElement()?.firstElementChild?.classList.toggle('marcador-destino', marcador === destino);
      }
    };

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
        autoPan: true,
        zIndexOffset: mk.seleccionado ? 1000 : 0,
      }).addTo(grupo);
      marcador.on('click', () => manejadores.current.alTocarMarcador?.(mk.id));
      puestos.push({ id: mk.id, marcador });
      marcador.on('drag', () => resaltar(debajoDe(marcador)?.marcador ?? null));
      marcador.on('dragend', () => {
        const ll = marcador.getLatLng();
        const sobre = debajoDe(marcador);
        resaltar(null);
        // El marcador vuelve a su sitio: solo se mueve de verdad cuando el cambio se confirma.
        const m = mapa.current!;
        const movido = m.latLngToContainerPoint(ll).distanceTo(m.latLngToContainerPoint([mk.punto.lat, mk.punto.lng]));
        marcador.setLatLng([mk.punto.lat, mk.punto.lng]);
        if (movido < TOQUE) manejadores.current.alTocarMarcador?.(mk.id);
        else manejadores.current.alSoltar?.(mk.id, { lat: ll.lat, lng: ll.lng }, sobre?.id ?? null);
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

  useEffect(() => {
    const m = mapa.current;
    if (!m || !props.mostrar) return;
    const { x: ancho, y: alto } = m.getSize();
    const aqui = m.latLngToContainerPoint([props.mostrar.lat, props.mostrar.lng]);
    if (aqui.x > 20 && aqui.x < ancho - 20 && aqui.y > 20 && aqui.y < alto * 0.4) return;
    const zoom = Math.max(m.getZoom(), 16);
    const centro = m.project([props.mostrar.lat, props.mostrar.lng], zoom).add([0, alto * 0.3]);
    m.setView(m.unproject(centro, zoom), zoom);
  }, [props.mostrar]);

  return <div ref={contenedor} className={`mapa ${props.className ?? ''}`} />;
}
