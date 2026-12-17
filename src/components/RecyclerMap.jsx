import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export default function RecyclerMap({ center, recyclers, selectedId, onSelect }) {
  const el = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)

  useEffect(() => {
    map.current = L.map(el.current, { scrollWheelZoom: false }).setView([center.lat, center.lng], 11)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map.current)
    layer.current = L.layerGroup().addTo(map.current)
    return () => { map.current.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!map.current) return
    layer.current.clearLayers()
    const points = [[center.lat, center.lng]]
    L.circleMarker([center.lat, center.lng], { radius: 8, color: '#0F4C3A', weight: 3, fillColor: '#F3F6EF', fillOpacity: 1 })
      .bindTooltip('You').addTo(layer.current)
    recyclers.forEach((r) => {
      const active = r.id === selectedId
      L.circleMarker([r.lat, r.lng], {
        radius: active ? 11 : 8, color: '#0F4C3A', weight: 2,
        fillColor: active ? '#D9A92B' : '#1E7A4F', fillOpacity: 1,
      }).bindTooltip(r.name).on('click', () => onSelect?.(r.id)).addTo(layer.current)
      points.push([r.lat, r.lng])
    })
    if (points.length > 1) map.current.fitBounds(points, { padding: [30, 30], maxZoom: 14 })
    else map.current.setView(points[0], 11)
  }, [center.lat, center.lng, recyclers, selectedId, onSelect])

  return <div ref={el} className="map" role="application" aria-label="Map of nearby recyclers" />
}
