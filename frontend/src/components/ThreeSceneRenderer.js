import * as THREE from 'three'

function addBox(parent, x, y, z, width, height, depth, color, roughness = 0.72) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 }),
  )
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

function addParticles(scene, count = 72, color = 0x818cf8, spread = 2.1) {
  const positions = []
  for (let index = 0; index < count; index += 1) {
    const angle = index * 2.399963
    const radius = 0.55 + (index % 13) * 0.105
    positions.push(
      Math.cos(angle) * radius * spread * 0.62,
      Math.sin(angle * 1.31) * radius * 0.74,
      Math.sin(angle) * 0.8,
    )
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  const particles = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({ color, size: 0.028, transparent: true, opacity: 0.8, sizeAttenuation: true }),
  )
  scene.add(particles)
  return particles
}

function addOrbit(parent, radius = 1.18, color = 0x22d3ee) {
  const orbit = new THREE.Mesh(
    new THREE.TorusGeometry(radius, 0.012, 8, 96),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78 }),
  )
  orbit.rotation.set(1.08, 0.16, -0.26)
  parent.add(orbit)
  return orbit
}

const CAMERA_PROFILES = {
  // Frame the document with breathing room so it reads as a floating CV,
  // instead of an oversized white plane behind the hero content.
  hero: { fov: 30, distance: 5.05, documentScale: 0.82 },
  auth: { fov: 32, distance: 4.85, documentScale: 1.25 },
  workspace: { fov: 36, distance: 5.35, documentScale: 1.08 },
  dashboard: { fov: 31, distance: 4.65, documentScale: 1.18 },
  scan: { fov: 34, distance: 5.1, documentScale: 1.16 },
  'scan-pending': { fov: 34, distance: 5.1, documentScale: 1.16 },
  shield: { fov: 34, distance: 5.4, documentScale: 1.3 },
}

function createDocumentScene(scene, variant) {
  scene.add(new THREE.AmbientLight(0xffffff, 2.1))
  const keyLight = new THREE.DirectionalLight(0xd9e8ff, 3.2)
  keyLight.position.set(-2.8, 3.5, 5)
  scene.add(keyLight)
  const rimLight = new THREE.PointLight(0x45d6ff, 11, 8)
  rimLight.position.set(2.2, -1.4, 2.2)
  scene.add(rimLight)

  const object = new THREE.Group()
  scene.add(object)
  addBox(object, 0, 0, 0, 1.42, 1.92, 0.09, 0x111c33, 0.52)
  addBox(object, 0, 0.76, 0.051, 1.28, 0.25, 0.025, 0x2563eb, 0.45)
  addBox(object, -0.43, 0.77, 0.09, 0.16, 0.16, 0.025, 0x22d3ee, 0.34)
  addBox(object, -0.07, 0.78, 0.09, 0.48, 0.035, 0.025, 0xf1f5f9, 0.6)
  addBox(object, -0.07, 0.70, 0.09, 0.34, 0.022, 0.025, 0x94a3b8, 0.6)

  const avatar = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 24, 18),
    new THREE.MeshStandardMaterial({ color: 0x818cf8, roughness: 0.42 }),
  )
  avatar.position.set(-0.48, 0.37, 0.12)
  object.add(avatar)
  addBox(object, 0.11, 0.42, 0.105, 0.78, 0.045, 0.025, 0x22d3ee)
  addBox(object, 0.01, 0.30, 0.105, 0.58, 0.025, 0.025, 0x64748b)

  const lineRows = [0.07, -0.10, -0.27, -0.44, -0.61]
  lineRows.forEach((y, index) => {
    addBox(object, -0.47, y, 0.105, 0.12, 0.12, 0.025, index < 3 ? 0x22d3ee : 0x64748b, 0.55)
    addBox(object, 0.08, y + 0.025, 0.105, index === 1 ? 0.73 : 0.82, 0.026, 0.025, 0x64748b, 0.72)
    addBox(object, -0.02, y - 0.035, 0.105, 0.62, 0.018, 0.025, 0x334155, 0.72)
  })

  const orbit = addOrbit(object)
  const particles = addParticles(scene)

  let scanBeam = null
  if (variant === 'scan') {
    scanBeam = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 0.035),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
    )
    scanBeam.position.z = 0.18
    object.add(scanBeam)
  }

  object.scale.setScalar(CAMERA_PROFILES[variant]?.documentScale ?? 1.16)
  return { object, particles, scanBeam, orbit }
}

function createAdminScene(scene) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.8))
  const keyLight = new THREE.DirectionalLight(0xdce7ff, 3.5)
  keyLight.position.set(-2.5, 3.4, 4)
  scene.add(keyLight)
  const rimLight = new THREE.PointLight(0x65dfff, 13, 9)
  rimLight.position.set(2.2, -1.4, 2.5)
  scene.add(rimLight)

  const shieldShape = new THREE.Shape()
  shieldShape.moveTo(0, 1.12)
  shieldShape.lineTo(0.82, 0.78)
  shieldShape.lineTo(0.7, -0.12)
  shieldShape.quadraticCurveTo(0.55, -0.75, 0, -1.04)
  shieldShape.quadraticCurveTo(-0.55, -0.75, -0.7, -0.12)
  shieldShape.lineTo(-0.82, 0.78)
  shieldShape.closePath()
  const shieldGeometry = new THREE.ExtrudeGeometry(shieldShape, {
    depth: 0.2,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.055,
    bevelThickness: 0.06,
  })
  shieldGeometry.center()
  const shield = new THREE.Mesh(
    shieldGeometry,
    new THREE.MeshStandardMaterial({ color: 0x4257a5, roughness: 0.32, metalness: 0.18 }),
  )
  const object = new THREE.Group()
  scene.add(object)
  object.add(shield)

  const insetShape = new THREE.Shape()
  insetShape.moveTo(0, 0.8)
  insetShape.lineTo(0.57, 0.56)
  insetShape.lineTo(0.48, -0.08)
  insetShape.quadraticCurveTo(0.36, -0.55, 0, -0.76)
  insetShape.quadraticCurveTo(-0.36, -0.55, -0.48, -0.08)
  insetShape.lineTo(-0.57, 0.56)
  insetShape.closePath()
  const inset = new THREE.Mesh(
    new THREE.ShapeGeometry(insetShape),
    new THREE.MeshBasicMaterial({ color: 0x718dff, side: THREE.DoubleSide }),
  )
  inset.position.z = 0.135
  object.add(inset)

  const lock = addBox(object, 0, -0.12, 0.25, 0.48, 0.38, 0.16, 0xf0f7e9, 0.42)
  lock.position.y = -0.1
  const shackle = new THREE.Mesh(
    new THREE.TorusGeometry(0.19, 0.045, 12, 40, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0xf0f7e9, roughness: 0.35, metalness: 0.12 }),
  )
  shackle.position.set(0, 0.13, 0.23)
  shackle.rotation.z = Math.PI
  object.add(shackle)

  const orbit = addOrbit(object, 1.32)
  const particles = addParticles(scene, 86, 0x818cf8)
  object.scale.setScalar(1.3)
  return { object, particles, orbit }
}

function createAuthScene(scene) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.8))
  const key = new THREE.PointLight(0x22d3ee, 18, 8)
  key.position.set(2.2, 2.1, 3.5)
  scene.add(key)
  const object = new THREE.Group()
  scene.add(object)
  const compass = new THREE.Mesh(
    new THREE.CylinderGeometry(0.94, 0.94, 0.18, 64),
    new THREE.MeshStandardMaterial({ color: 0x172540, roughness: 0.28, metalness: 0.52 }),
  )
  compass.rotation.x = 0.18
  object.add(compass)
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.018, 10, 96),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee }),
  )
  ring.position.z = 0.13
  object.add(ring)
  const needleShape = new THREE.Shape()
  needleShape.moveTo(0, 0.64)
  needleShape.lineTo(0.18, 0)
  needleShape.lineTo(0, -0.62)
  needleShape.lineTo(-0.18, 0)
  needleShape.closePath()
  const needle = new THREE.Mesh(
    new THREE.ShapeGeometry(needleShape),
    new THREE.MeshBasicMaterial({ color: 0x818cf8, side: THREE.DoubleSide }),
  )
  needle.position.z = 0.15
  object.add(needle)
  const orbit = addOrbit(object, 1.35, 0x818cf8)
  const particles = addParticles(scene, 60, 0x22d3ee)
  object.scale.setScalar(1.08)
  return { object, particles, orbit }
}

function createWorkspaceScene(scene) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.9))
  const key = new THREE.DirectionalLight(0xd8e8ff, 3)
  key.position.set(-3, 4, 5)
  scene.add(key)
  const object = new THREE.Group()
  scene.add(object)
  const bars = [0.65, 1.15, 0.88, 1.55, 1.3]
  bars.forEach((height, index) => {
    const bar = addBox(object, (index - 2) * 0.46, height / 2 - 0.65, 0, 0.25, height, 0.3, index === 3 ? 0x22d3ee : 0x2563eb, 0.38)
    bar.material.metalness = 0.18
    addBox(object, (index - 2) * 0.46, -0.73, 0, 0.34, 0.045, 0.34, 0x334155)
  })
  const orbit = addOrbit(object, 1.5)
  const particles = addParticles(scene, 58, 0x818cf8, 1.8)
  object.scale.setScalar(1.18)
  return { object, particles, orbit }
}

function createDashboardScene(scene) {
  scene.add(new THREE.AmbientLight(0xffffff, 1.8))
  const key = new THREE.PointLight(0x818cf8, 16, 8)
  key.position.set(2.1, 2.4, 4)
  scene.add(key)
  const object = new THREE.Group()
  scene.add(object)
  const colors = [0x22d3ee, 0x818cf8, 0x2563eb]
  colors.forEach((color, index) => {
    const tile = addBox(object, (index - 1) * 0.82, 0.12, index === 1 ? 0.12 : 0, 0.68, 0.82, 0.14, 0x172540, 0.35)
    tile.material.metalness = 0.2
    addBox(tile, 0, 0.12, 0.08, 0.24, 0.24, 0.025, color, 0.4)
    addBox(tile, 0, -0.18, 0.08, 0.42, 0.035, 0.025, 0x94a3b8, 0.7)
  })
  const orbit = addOrbit(object, 1.58)
  const particles = addParticles(scene, 54, 0x22d3ee, 1.7)
  object.scale.setScalar(1.04)
  return { object, particles, orbit }
}

export function mountThreeScene(host, variant) {
  let renderer
  let resizeObserver
  let animationFrame = 0
  const scene = new THREE.Scene()
  const cameraProfile = CAMERA_PROFILES[variant] ?? CAMERA_PROFILES.workspace
  const camera = new THREE.PerspectiveCamera(cameraProfile.fov, 1, 0.1, 30)
  camera.position.set(0, 0, cameraProfile.distance)
  const pointer = { x: 0, y: 0 }
  const target = { x: 0, y: 0 }
  const startedAt = performance.now()
  const frameInterval = 1000 / 60
  let lastRenderAt = 0
  let cleanupComplete = false
  let contents

  const onPointerMove = (event) => {
    const rect = host.getBoundingClientRect()
    const inside = event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom
    pointer.x = inside ? ((event.clientX - rect.left) / rect.width - 0.5) * 0.62 : 0
    pointer.y = inside ? ((event.clientY - rect.top) / rect.height - 0.5) * 0.5 : 0
  }
  const onPointerLeave = () => { pointer.x = 0; pointer.y = 0 }
  const cleanup = () => {
    if (cleanupComplete) return
    cleanupComplete = true
    window.cancelAnimationFrame(animationFrame)
    resizeObserver?.disconnect()
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('blur', onPointerLeave)
    scene.traverse((item) => {
      item.geometry?.dispose()
      if (Array.isArray(item.material)) item.material.forEach((material) => material.dispose())
      else item.material?.dispose()
    })
    renderer?.dispose()
    renderer?.domElement.remove()
    host.classList.remove('cc-three-ready')
  }

  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.1))
    // Keep the WebGL canvas transparent while using the site's navy as its
    // fallback clear color, so a lost alpha channel never produces a black slab.
    renderer.setClearColor(0x050816, 0)
    renderer.setClearAlpha(0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.domElement.className = 'cc-immersive-three-canvas'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    host.appendChild(renderer.domElement)
    host.classList.add('cc-three-ready')

    if (variant === 'shield') contents = createAdminScene(scene)
    else if (variant === 'auth') contents = createAuthScene(scene)
    else if (variant === 'workspace') contents = createWorkspaceScene(scene)
    else if (variant === 'dashboard') contents = createDashboardScene(scene)
    else contents = createDocumentScene(scene, variant)
    const resize = () => {
      const { width, height } = host.getBoundingClientRect()
      if (width < 1 || height < 1) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(host)
    resize()
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('blur', onPointerLeave)

    const render = (now) => {
      if (now - lastRenderAt < frameInterval) {
        animationFrame = window.requestAnimationFrame(render)
        return
      }
      lastRenderAt = now
      const elapsed = (now - startedAt) / 1000
      target.x += (pointer.y * 0.42 - target.x) * 0.035
      target.y += (pointer.x * 0.55 - target.y) * 0.035
      contents.object.rotation.x = target.x + Math.sin(elapsed * 0.72) * (variant === 'shield' ? 0.055 : 0.035)
      contents.object.rotation.y = target.y + Math.sin(elapsed * 0.48) * (variant === 'shield' ? 0.11 : 0.075)
      contents.object.position.y = Math.sin(elapsed * 0.9) * 0.045
      contents.orbit.rotation.z = -0.26 + elapsed * 0.075
      contents.particles.rotation.y = elapsed * 0.055
      contents.particles.rotation.x = Math.sin(elapsed * 0.28) * 0.08
      if (contents.scanBeam) contents.scanBeam.position.y = Math.sin(elapsed * 2.05) * 0.9
      renderer.render(scene, camera)
      animationFrame = window.requestAnimationFrame(render)
    }
    animationFrame = window.requestAnimationFrame(render)
    return cleanup
  } catch (error) {
    cleanup()
    throw error
  }
}
