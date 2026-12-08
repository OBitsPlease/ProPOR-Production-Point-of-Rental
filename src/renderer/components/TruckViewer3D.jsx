import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, Grid, Html } from '@react-three/drei'
import * as THREE from 'three'

const IN_TO_M = 0.0254

// ── Check if two boxes overlap (world inches) ────────────────────────────
function boxesOverlap(a, b) {
  const eps = 0.01 // floating-point tolerance only; real case overlap is rejected
  return (
    a.x     < b.x + b.l - eps && a.x + a.l > b.x + eps &&
    a.y     < b.y + b.w - eps && a.y + a.w > b.y + eps &&
    a.z     < b.z + b.h - eps && a.z + a.h > b.z + eps
  )
}

// ── Single packed box mesh ────────────────────────────────────────────────
function PackedBox({
  box, clipX, clipY, clipZ, explodeAmount,
  isHovered, onHover, onUnhover,
  isDragging, isOverlapping,
  editMode, onDragStart, onSelect,
}) {
  const meshRef = useRef()

  // Explode: push box away from truck center on load-order axis (disabled in edit mode)
  const explodeOffset = editMode ? 0 : explodeAmount * box.loadOrder * 0.01

  const cx = box.x + box.l / 2 + explodeOffset
  const cy = box.y + box.w / 2
  const cz = box.z + box.h / 2

  // Clip: hide box if its center is beyond the clip planes
  const visible = (
    (cx * IN_TO_M) <= (clipX) + 0.001 &&
    (cy * IN_TO_M) <= (clipY) + 0.001 &&
    (cz * IN_TO_M) <= (clipZ) + 0.001
  )

  if (!visible) return null

  const color = box.department_color || '#6b7280'
  const rgb = new THREE.Color(color)

  // Visual state
  let opacity = isHovered ? 0.95 : 0.75
  let edgeColor = isHovered ? '#ffffff' : rgb.clone().multiplyScalar(1.5)
  let boxColor = rgb
  if (isDragging) { opacity = 0.9; edgeColor = '#facc15' }
  if (isOverlapping && !isDragging) { boxColor = new THREE.Color('#ef4444'); edgeColor = '#ff0000'; opacity = 0.85 }

  return (
    <group position={[cx * IN_TO_M, cz * IN_TO_M, cy * IN_TO_M]}>
      {/* Solid face */}
      <mesh
        ref={meshRef}
        onPointerOver={(e) => { e.stopPropagation(); onHover(box) }}
        onPointerOut={(e) => { e.stopPropagation(); onUnhover() }}
        onClick={(e) => { e.stopPropagation(); onSelect(box) }}
        onPointerDown={editMode ? (e) => { e.stopPropagation(); onDragStart(e, box) } : undefined}
      >
        <boxGeometry args={[box.l * IN_TO_M, box.h * IN_TO_M, box.w * IN_TO_M]} />
        <meshStandardMaterial
          color={boxColor}
          transparent
          opacity={opacity}
          roughness={0.6}
          metalness={0.1}
        />
      </mesh>
      {/* Wireframe edges */}
      <lineSegments>
        <edgesGeometry args={[new THREE.BoxGeometry(box.l * IN_TO_M, box.h * IN_TO_M, box.w * IN_TO_M)]} />
        <lineBasicMaterial color={edgeColor} linewidth={1} />
      </lineSegments>
      {/* Edit mode: show drag handle indicator */}
      {editMode && isHovered && !isDragging && (
        <Html center distanceFactor={6}>
          <div style={{
            background: 'rgba(250,204,21,0.9)', color: '#000', fontSize: '10px',
            padding: '2px 6px', borderRadius: '3px', fontWeight: 'bold',
            pointerEvents: 'none', whiteSpace: 'nowrap',
          }}>drag to move</div>
        </Html>
      )}
    </group>
  )
}

// ── Invisible drag plane (floor XZ or vertical XY) ───────────────────────
function DragPlane({ onMove, planeY, isVertical }) {
  const { camera, gl } = useThree()
  const planeRef = useRef(new THREE.Plane())

  useFrame(() => {
    if (isVertical) {
      // XY plane (vertical drag: constant Z through drag start)
      planeRef.current.set(new THREE.Vector3(0, 0, 1), -planeY)
    } else {
      // XZ plane (floor drag: constant Y = floor)
      planeRef.current.set(new THREE.Vector3(0, 1, 0), -planeY)
    }
  })

  const handlePointerMove = useCallback((e) => {
    const raycaster = new THREE.Raycaster()
    const rect = gl.domElement.getBoundingClientRect()
    const mouse = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    raycaster.setFromCamera(mouse, camera)
    const target = new THREE.Vector3()
    raycaster.ray.intersectPlane(planeRef.current, target)
    if (target) onMove(target)
  }, [camera, gl, onMove])

  return (
    <mesh
      position={[0, 0, 0]}
      rotation={isVertical ? [0, 0, 0] : [-Math.PI / 2, 0, 0]}
      onPointerMove={handlePointerMove}
      visible={false}
    >
      <planeGeometry args={[1000, 1000]} />
      <meshBasicMaterial side={THREE.DoubleSide} transparent opacity={0} />
    </mesh>
  )
}

// ── Truck wireframe shell ─────────────────────────────────────────────────
function TruckShell({ truck }) {
  const l = truck.length * IN_TO_M
  const w = truck.width * IN_TO_M
  const h = truck.height * IN_TO_M

  const geo = useMemo(() => new THREE.BoxGeometry(l, h, w), [l, h, w])
  const edges = useMemo(() => new THREE.EdgesGeometry(geo), [geo])

  return (
    <group position={[l / 2, h / 2, w / 2]}>
      {/* Transparent shell */}
      <mesh>
        <primitive object={geo} />
        <meshStandardMaterial color="#1a2a4a" transparent opacity={0.08} side={THREE.BackSide} />
      </mesh>
      {/* Wire edges */}
      <lineSegments>
        <primitive object={edges} />
        <lineBasicMaterial color="#4f8ef7" linewidth={2} />
      </lineSegments>
    </group>
  )
}

// ── Main scene ────────────────────────────────────────────────────────────
function Scene({
  truck, packed, clipX, clipY, clipZ, explodeAmount,
  onHover, onUnhover, hoveredBox,
  editMode, draggingBox, overlappingIds,
  onDragStart, onSelect, onDragMove, onDragEnd,
  dragPlaneY, dragIsVertical,
}) {
  const IN_TO_M_local = IN_TO_M
  const l = truck.length * IN_TO_M_local
  const w = truck.width  * IN_TO_M_local
  const h = truck.height * IN_TO_M_local

  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 8, 5]} intensity={0.8} castShadow />
      <directionalLight position={[-3, 4, -3]} intensity={0.3} />
      <pointLight position={[l / 2, 3, w / 2]} intensity={0.4} color="#4f8ef7" />

      <TruckShell truck={truck} />

      {/* CAB / DOOR labels — Html projects 3D position to screen so they rotate with the scene */}
      <Html position={[0, h * 0.55, w / 2]} center>
        <div style={{
          color: '#22c55e', fontWeight: 'bold', fontSize: '13px',
          background: 'rgba(0,0,0,0.75)', padding: '3px 8px',
          borderRadius: '4px', border: '1px solid #22c55e',
          userSelect: 'none', pointerEvents: 'none', whiteSpace: 'nowrap'
        }}>CAB</div>
      </Html>
      <Html position={[l, h * 0.55, w / 2]} center>
        <div style={{
          color: '#f97316', fontWeight: 'bold', fontSize: '13px',
          background: 'rgba(0,0,0,0.75)', padding: '3px 8px',
          borderRadius: '4px', border: '1px solid #f97316',
          userSelect: 'none', pointerEvents: 'none', whiteSpace: 'nowrap'
        }}>DOOR</div>
      </Html>

      {packed.map((box, i) => (
        <PackedBox
          key={`${box.id}-${box.unitIndex}-${i}`}
          box={box}
          clipX={clipX}
          clipY={clipY}
          clipZ={clipZ}
          explodeAmount={explodeAmount}
          isHovered={hoveredBox && hoveredBox.id === box.id && hoveredBox.unitIndex === box.unitIndex}
          onHover={onHover}
          onUnhover={onUnhover}
          editMode={editMode}
          isDragging={draggingBox && draggingBox.id === box.id && draggingBox.unitIndex === box.unitIndex}
          isOverlapping={overlappingIds && overlappingIds.has(`${box.id}-${box.unitIndex}`)}
          onDragStart={onDragStart}
          onSelect={onSelect}
        />
      ))}

      {/* Full-scene drag plane when dragging */}
      {editMode && draggingBox && (
        <DragPlane
          onMove={onDragMove}
          planeY={dragPlaneY}
          isVertical={dragIsVertical}
        />
      )}

      {/* Click anywhere to end drag */}
      {editMode && draggingBox && (
        <mesh
          position={[l / 2, h / 2, w / 2]}
          onPointerUp={onDragEnd}
          visible={false}
        >
          <boxGeometry args={[1000, 1000, 1000]} />
          <meshBasicMaterial transparent opacity={0} />
        </mesh>
      )}

      <Grid
        position={[l / 2, 0, w / 2]}
        args={[l + 2, w + 2]}
        cellSize={0.3}
        cellThickness={0.5}
        cellColor={editMode ? '#1a3a1a' : '#2d2d40'}
        sectionSize={1}
        sectionThickness={1}
        sectionColor={editMode ? '#2a5a2a' : '#3d3d55'}
        fadeDistance={20}
        fadeStrength={2}
        followCamera={false}
        infiniteGrid={false}
      />
    </>
  )
}

// ── Tooltip overlay ───────────────────────────────────────────────────────
function BoxTooltip({ box }) {
  if (!box) return null
  return (
    <div className="absolute top-4 right-4 card z-10 text-sm min-w-48 pointer-events-none">
      <div className="flex items-center gap-2 mb-2">
        <div
          className="w-3 h-3 rounded-sm"
          style={{ backgroundColor: box.department_color || '#6b7280' }}
        />
        <span className="font-semibold text-white">{box.name}</span>
      </div>
      {box.sku && <div className="text-gray-400 text-xs mb-1">SKU: {box.sku}</div>}
      {box.department_name && (
        <div className="text-xs text-gray-400 mb-1">Dept: {box.department_name}</div>
      )}
      <div className="text-xs text-gray-300">
        {box.l}" × {box.w}" × {box.h}"
      </div>
      <div className="text-xs text-gray-400">
        {box.weight ? `${box.weight} lbs` : 'Weight N/A'}
      </div>
      <div className="text-xs text-gray-500 mt-1">
        Load order: #{box.loadOrder}
      </div>
    </div>
  )
}

// ── Exported viewer component ─────────────────────────────────────────────
class CanvasErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(e) { return { error: e } }
  render() {
    if (this.state.error) {
      return (
        <div className="flex items-center justify-center h-full bg-dark-900 text-red-400 text-sm p-6 text-center">
          <div>
            <div className="text-2xl mb-2">⚠️</div>
            <div className="font-semibold mb-1">3D view error</div>
            <div className="text-xs text-gray-500">{String(this.state.error.message)}</div>
            <button
              className="mt-3 btn-secondary !text-xs"
              onClick={() => this.setState({ error: null })}
            >Retry</button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export default function TruckViewer3D({ truck, packed, editMode, onBoxMoved, onRememberRotation }) {
  const [hoveredBox, setHoveredBox] = useState(null)
  const [selectedBox, setSelectedBox] = useState(null)
  const [explodeAmount, setExplodeAmount] = useState(0)
  const [clipX, setClipX] = useState(truck ? truck.length * IN_TO_M : 100)
  const [clipY, setClipY] = useState(truck ? truck.width * IN_TO_M : 100)
  const [clipZ, setClipZ] = useState(truck ? truck.height * IN_TO_M : 100)
  const [perspective, setPerspective] = useState(true)
  const [webglFailed, setWebglFailed] = useState(false)

  // Drag state
  const [draggingBox, setDraggingBox] = useState(null)      // the box being dragged (copy)
  const [dragOffset, setDragOffset] = useState(null)        // {dx, dy, dz} from box origin to pick point
  const [dragIsVertical, setDragIsVertical] = useState(false) // Shift = vertical mode
  const [dragPlaneY, setDragPlaneY] = useState(0)           // the plane's constant coordinate
  const [overlappingIds, setOverlappingIds] = useState(null) // Set of key strings
  const [snapEnabled, setSnapEnabled] = useState(true)      // proximity snap toggle

  // Ref to avoid stale closure in drag handlers
  const dragBoxRef = useRef(null)
  const dragOffsetRef = useRef(null)
  const dragVertRef = useRef(false)
  const packedRef = useRef(packed)
  const snapEnabledRef = useRef(true)
  useEffect(() => { packedRef.current = packed }, [packed])

  const rotateSelected = useCallback((axis) => {
    if (!selectedBox || !onBoxMoved) return
    if (axis === 'yaw' && (selectedBox.can_rotate_lr === 0 || selectedBox.can_rotate_lr === false)) return
    if (axis === 'tip' && (selectedBox.can_tip_side === 0 || selectedBox.can_tip_side === false)) return
    const current = packedRef.current.find(b => b.id === selectedBox.id && b.unitIndex === selectedBox.unitIndex)
    if (!current) return
    const dims = axis === 'yaw'
      ? { l: current.w, w: current.l, h: current.h, isRotated: !current.isRotated, isTipped: current.isTipped }
      : { l: current.h, w: current.w, h: current.l, isRotated: current.isRotated, isTipped: !current.isTipped }
    const rotated = {
      ...current,
      ...dims,
      x: Math.max(0, Math.min(truck.length - 12 - dims.l, current.x)),
      y: Math.max(0, Math.min(truck.width - dims.w, current.y)),
      z: Math.max(0, Math.min(truck.height - dims.h, current.z)),
    }
    rotated.orientationChanged = rotated.l !== rotated.length || rotated.w !== rotated.width || rotated.h !== rotated.height
    onBoxMoved(rotated)
    setSelectedBox(rotated)
  }, [selectedBox, onBoxMoved, truck])

  useEffect(() => {
    if (!editMode || !selectedBox) return
    const onKeyDown = (e) => {
      if (e.target?.matches('input, textarea, select, [contenteditable="true"]')) return
      if (e.key.toLowerCase() === 'r') { e.preventDefault(); rotateSelected('yaw') }
      if (e.key.toLowerCase() === 't') { e.preventDefault(); rotateSelected('tip') }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [editMode, selectedBox, rotateSelected])


  if (!truck) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        Select a truck profile to see the 3D view
      </div>
    )
  }

  const tl = truck.length * IN_TO_M
  const tw = truck.width * IN_TO_M
  const th = truck.height * IN_TO_M

  // Snap position to 1-inch grid (when snap on), clamped within truck bounds
  const snapAndClamp = useCallback((box, rawX, rawY, rawZ) => {
    const DOOR_CLEARANCE = 12
    let x = rawX, y = rawY, z = rawZ
    if (snapEnabledRef.current) {
      const snap = 1 // 1 inch grid
      x = Math.round(rawX / snap) * snap
      y = Math.round(rawY / snap) * snap
      z = Math.round(rawZ / snap) * snap
    }
    x = Math.max(0, Math.min(truck.length - DOOR_CLEARANCE - box.l, x))
    y = Math.max(0, Math.min(truck.width - box.w, y))
    z = Math.max(0, Math.min(truck.height - box.h, z))
    return { x, y, z }
  }, [truck])

  const handleDragStart = useCallback((e, box) => {
    if (!editMode) return
    const isVertical = e.shiftKey
    dragVertRef.current = isVertical
    setDragIsVertical(isVertical)

    // dragPlaneY: for floor drag = box bottom Y in metres; for vertical = box front Z in metres
    const planeVal = isVertical
      ? (box.y + box.w / 2) * IN_TO_M   // Z in world (R3F world: z = y in inches)
      : box.z * IN_TO_M                   // floor height in world Y

    setDragPlaneY(planeVal)
    // Keep the clicked point anchored to the cursor instead of snapping the box center to it.
    const point = e.point
    const offset = point ? {
      dx: point.x / IN_TO_M - box.x,
      dy: point.z / IN_TO_M - box.y,
      dz: point.y / IN_TO_M - box.z,
    } : { dx: box.l / 2, dy: box.w / 2, dz: box.h / 2 }
    dragBoxRef.current = { ...box }
    setDraggingBox({ ...box })
    dragOffsetRef.current = offset
    setDragOffset(offset)
  }, [editMode])

  const handleDragMove = useCallback((worldPoint) => {
    const box = dragBoxRef.current
    if (!box) return
    const isVert = dragVertRef.current

    let rawX, rawY, rawZ
    if (isVert) {
      // world: x→x, y→z(height), z→y(width) in inches
      rawX = worldPoint.x / IN_TO_M - (dragOffsetRef.current?.dx ?? box.l / 2)
      rawY = box.y                                 // keep y fixed
      rawZ = worldPoint.y / IN_TO_M - (dragOffsetRef.current?.dz ?? box.h / 2)   // vertical = world Y
    } else {
      // floor plane: world x→x, world z→y(width), y is floor
      rawX = worldPoint.x / IN_TO_M - (dragOffsetRef.current?.dx ?? box.l / 2)
      rawY = worldPoint.z / IN_TO_M - (dragOffsetRef.current?.dy ?? box.w / 2)
      rawZ = box.z                                 // keep height fixed
    }

    const proposed = snapAndClamp(box, rawX, rawY, rawZ)
    const others = packedRef.current.filter(b =>
      !(b.id === box.id && b.unitIndex === box.unitIndex)
    )
    const collides = (pos) => {
      const candidate = { ...box, ...pos }
      return others.some(other => boxesOverlap(candidate, other))
    }

    let snapped = proposed
    if (snapEnabledRef.current) {
      const SNAP_DIST = 8
      const candidates = [proposed]
      if (isVert) {
        const levels = [0, ...others.map(b => b.z + b.h)]
        for (const level of levels) {
          if (Math.abs(level - proposed.z) <= SNAP_DIST) {
            candidates.push(snapAndClamp(box, proposed.x, proposed.y, level))
          }
        }
      } else {
        const xPositions = [proposed.x]
        const yPositions = [proposed.y]
        for (const other of others) {
          const xs = [other.x + other.l, other.x - box.l, other.x, other.x + other.l - box.l]
          const ys = [other.y + other.w, other.y - box.w, other.y, other.y + other.w - box.w]
          xs.forEach(x => { if (Math.abs(x - proposed.x) <= SNAP_DIST) xPositions.push(x) })
          ys.forEach(y => { if (Math.abs(y - proposed.y) <= SNAP_DIST) yPositions.push(y) })
        }
        for (const x of xPositions) {
          for (const y of yPositions) candidates.push(snapAndClamp(box, x, y, proposed.z))
        }
      }

      const unique = [...new Map(candidates.map(pos => [`${pos.x},${pos.y},${pos.z}`, pos])).values()]
      const valid = unique.filter(pos => !collides(pos))
      if (valid.length) {
        snapped = valid.reduce((best, pos) => {
          const d = (pos.x - proposed.x) ** 2 + (pos.y - proposed.y) ** 2 + (pos.z - proposed.z) ** 2
          const bestD = (best.x - proposed.x) ** 2 + (best.y - proposed.y) ** 2 + (best.z - proposed.z) ** 2
          return d < bestD ? pos : best
        }, valid[0])
      }
    }

    // Never preview or commit an overlapping placement. Keep the last valid point while the cursor crosses obstacles.
    const candidate = { ...box, ...snapped }
    const hits = new Set()
    for (const other of others) {
      if (boxesOverlap(candidate, other)) hits.add(`${other.id}-${other.unitIndex}`)
    }
    if (hits.size > 0) {
      setOverlappingIds(hits)
      return
    }
    setOverlappingIds(null)

    // Update dragging box position for live preview
    const updated = { ...box, ...snapped }
    dragBoxRef.current = updated
    setDraggingBox(updated)
  }, [snapAndClamp])

  const handleDragEnd = useCallback(() => {
    const box = dragBoxRef.current
    if (!box) return
    dragBoxRef.current = null
    setDraggingBox(null)
    setOverlappingIds(null)
    const original = packedRef.current.find(b => b.id === box.id && b.unitIndex === box.unitIndex)
    const changed = original && (original.x !== box.x || original.y !== box.y || original.z !== box.z)
    if (changed && onBoxMoved) onBoxMoved(box)
  }, [onBoxMoved])

  // Build the packed array with dragging box substituted in for live preview
  const displayPacked = useMemo(() => {
    if (!draggingBox) return packed
    return packed.map(b =>
      (b.id === draggingBox.id && b.unitIndex === draggingBox.unitIndex) ? draggingBox : b
    )
  }, [packed, draggingBox])

  return (
    <div className="relative w-full h-full flex flex-col">
      {/* Controls bar */}
      <div className="flex items-center gap-4 px-3 py-2 bg-dark-800 border-b border-dark-600 text-xs flex-wrap">
        {/* Edit mode indicator + snap toggle */}
        {editMode && (
          <>
            <div className="flex items-center gap-2 px-2 py-1 rounded-md bg-yellow-500/20 border border-yellow-500/40 text-yellow-400 font-semibold text-xs">
              ✏️ Edit Mode — drag cases to reposition · Shift+drag = up/down · Ctrl+Z = undo
            </div>
            <button
              onClick={() => {
                const next = !snapEnabled
                setSnapEnabled(next)
                snapEnabledRef.current = next
              }}
              title={snapEnabled ? 'Snap to cases: ON — click to disable' : 'Snap to cases: OFF — click to enable'}
              className={`flex items-center gap-1.5 px-2 py-1 rounded border text-xs font-medium transition-colors ${
                snapEnabled
                  ? 'bg-blue-500/20 border-blue-500/50 text-blue-400'
                  : 'border-dark-500 text-gray-500 hover:text-gray-300'
              }`}
            >
              🧲 Snap {snapEnabled ? 'ON' : 'OFF'}
            </button>
          </>
        )}

        {!editMode && (
          <>
            {/* Layer sliders */}
            <div className="flex items-center gap-2">
              <span className="text-gray-400 font-medium">Front Clip:</span>
              <input
                type="range" min={0} max={tl} step={tl / 100}
                value={clipX} onChange={e => setClipX(parseFloat(e.target.value))}
                className="w-24 accent-blue-500"
              />
              <span className="text-gray-500 w-12">{Math.round((clipX / tl) * 100)}%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-400 font-medium">Side Clip:</span>
              <input
                type="range" min={0} max={tw} step={tw / 100}
                value={clipY} onChange={e => setClipY(parseFloat(e.target.value))}
                className="w-24 accent-purple-500"
              />
              <span className="text-gray-500 w-12">{Math.round((clipY / tw) * 100)}%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-gray-400 font-medium">Height Clip:</span>
              <input
                type="range" min={0} max={th} step={th / 100}
                value={clipZ} onChange={e => setClipZ(parseFloat(e.target.value))}
                className="w-24 accent-teal-500"
              />
              <span className="text-gray-500 w-12">{Math.round((clipZ / th) * 100)}%</span>
            </div>
            <div className="flex items-center gap-2 border-l border-dark-500 pl-4">
              <span className="text-gray-400 font-medium">Explode:</span>
              <input
                type="range" min={0} max={100} step={1}
                value={explodeAmount} onChange={e => setExplodeAmount(parseFloat(e.target.value))}
                className="w-24 accent-orange-400"
              />
            </div>
            <button
              onClick={() => { setClipX(tl); setClipY(tw); setClipZ(th); setExplodeAmount(0) }}
              className="btn-secondary !py-1 !px-2 text-xs ml-auto"
            >
              Reset View
            </button>
            <button
              onClick={() => setPerspective(p => !p)}
              className="btn-secondary !py-1 !px-2 text-xs"
            >
              {perspective ? 'Isometric' : 'Perspective'}
            </button>
          </>
        )}
      </div>

      {editMode && selectedBox && (
        <div className="absolute top-12 left-3 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-dark-500 bg-dark-800/95 p-2 shadow-xl">
          <span className="max-w-40 truncate px-1 text-xs font-medium text-white">{selectedBox.name}</span>
          <button className="btn-secondary !py-1 !px-2 text-xs disabled:opacity-40" disabled={selectedBox.can_rotate_lr === 0 || selectedBox.can_rotate_lr === false} onClick={() => rotateSelected('yaw')} title="Rotate left/right (R)">Rotate L/R <kbd className="ml-1 text-gray-500">R</kbd></button>
          <button className="btn-secondary !py-1 !px-2 text-xs disabled:opacity-40" disabled={selectedBox.can_tip_side === 0 || selectedBox.can_tip_side === false} onClick={() => rotateSelected('tip')} title="Tip onto a side (T)">Tip <kbd className="ml-1 text-gray-500">T</kbd></button>
          <button className="btn-primary !py-1 !px-2 text-xs" onClick={() => onRememberRotation?.(selectedBox)} title="Remember this case orientation, not its position">Remember Rotation</button>
        </div>
      )}

      {/* Canvas */}
      <div className="flex-1 relative">
        {webglFailed ? (
          <div className="h-full overflow-auto bg-dark-900 p-4">
            <div className="flex items-center gap-2 mb-4 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
              <span>⚠️</span>
              <span>3D view unavailable (WebGL not supported). Showing load order table.</span>
              <button className="ml-auto text-xs text-amber-400 hover:text-white underline" onClick={() => setWebglFailed(false)}>Retry 3D</button>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-500 border-b border-dark-600">
                  <th className="pb-2 pr-3">#</th>
                  <th className="pb-2 pr-3">Case</th>
                  <th className="pb-2 pr-3">Dept</th>
                  <th className="pb-2 pr-3">Dims (L×W×H)</th>
                  <th className="pb-2 pr-3">Weight</th>
                  <th className="pb-2">Position (x,y,z)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-700">
                {[...(packed || [])].sort((a, b) => (a.loadOrder || 0) - (b.loadOrder || 0)).map((b, i) => (
                  <tr key={i} className="hover:bg-dark-800">
                    <td className="py-2 pr-3 text-gray-400">{b.loadOrder || i + 1}</td>
                    <td className="py-2 pr-3 text-white font-medium">{b.name}</td>
                    <td className="py-2 pr-3">
                      <span className="inline-block w-2 h-2 rounded-full mr-1.5" style={{ background: b.department_color || '#6b7280' }} />
                      <span className="text-gray-400">{b.department_name || '—'}</span>
                    </td>
                    <td className="py-2 pr-3 text-gray-400 font-mono">{b.l}"×{b.w}"×{b.h}"</td>
                    <td className="py-2 pr-3 text-gray-400">{b.weight ? `${b.weight} lbs` : '—'}</td>
                    <td className="py-2 text-gray-500 font-mono">{Math.round(b.x)},{Math.round(b.y)},{Math.round(b.z)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
        <CanvasErrorBoundary>
          <Canvas
            camera={
              perspective
                ? { position: [tl * 0.8, th * 1.2, tw * 1.8], fov: 50, near: 0.01, far: 100 }
                : { position: [tl * 0.8, th * 1.2, tw * 1.8], fov: 10, near: 0.01, far: 200 }
            }
            style={{ background: '#0a0a0f', cursor: editMode ? (draggingBox ? 'grabbing' : 'grab') : 'default' }}
            shadows
            onPointerUp={draggingBox ? handleDragEnd : undefined}
            onCreated={({ gl }) => {
              // Detect WebGL context loss and fall back to table view
              const canvas = gl.domElement
              canvas.addEventListener('webglcontextlost', () => setWebglFailed(true), { once: true })
              // If context is already lost at creation time
              if (!gl.getContext()) setWebglFailed(true)
            }}
          >
            <Scene
              truck={truck}
              packed={displayPacked}
              clipX={editMode ? tl : clipX}
              clipY={editMode ? tw : clipY}
              clipZ={editMode ? th : clipZ}
              explodeAmount={explodeAmount}
              onHover={setHoveredBox}
              onUnhover={() => setHoveredBox(null)}
              onSelect={setSelectedBox}
              hoveredBox={hoveredBox}
              editMode={editMode}
              draggingBox={draggingBox}
              overlappingIds={overlappingIds}
              onDragStart={handleDragStart}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
              dragPlaneY={dragPlaneY}
              dragIsVertical={dragIsVertical}
            />
            <OrbitControls
              enabled={!editMode || !draggingBox}
              enableRotate={!editMode}
              enableDamping
              dampingFactor={0.08}
              minDistance={0.5}
              maxDistance={30}
              target={[tl / 2, th / 2, tw / 2]}
            />
          </Canvas>
        </CanvasErrorBoundary>
        )} {/* end webglFailed ternary */}

        <BoxTooltip box={hoveredBox} />

        {/* Overlap warning */}
        {overlappingIds && overlappingIds.size > 0 && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-red-900/80 border border-red-500 text-red-200 text-xs px-3 py-1.5 rounded-lg pointer-events-none">
            ⚠ Blocked by {overlappingIds.size} case{overlappingIds.size > 1 ? 's' : ''} — move to a clear position
          </div>
        )}
      </div>
    </div>
  )
}
