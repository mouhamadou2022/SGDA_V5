'use client'

// Scène 3D cinématique — décollage (connexion) et atterrissage (déconnexion).
// Three.js est chargé à la demande pour ne pas alourdir le bundle initial.
// Toute défaillance WebGL renvoie vers le splash 2D existant (onUnavailable).

import { useEffect, useRef } from 'react'

export type FlightMode = 'takeoff' | 'landing'

interface FlightScene3DProps {
  mode: FlightMode
  onReady?: () => void
  onUnavailable?: () => void
  onCycle?: () => void
}

export default function FlightScene3D({ mode, onReady, onUnavailable, onCycle }: FlightScene3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const callbacksRef = useRef({ onReady, onUnavailable, onCycle })
  callbacksRef.current = { onReady, onUnavailable, onCycle }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let cancelled = false
    let raf = 0
    let renderer: import('three').WebGLRenderer | null = null
    let camera: import('three').PerspectiveCamera | null = null
    let resizeObserver: ResizeObserver | null = null
    let sceneRef: import('three').Scene | null = null
    let planeRoot: import('three').Group | null = null
    let planeModel: import('three').Group | null = null
    let gearGroup: import('three').Group | null = null
    let beaconMat: import('three').MeshBasicMaterial | null = null
    let cycleStart = 0
    let elapsed = 0
    const LOOP_TAKEOFF = 9
    const LANDING_DURATION = 3.2

    const finish = () => {
      if (cancelled) return
      callbacksRef.current.onUnavailable?.()
    }

    const start = async () => {
      let THREE: typeof import('three')
      try {
        THREE = await import('three')
      } catch {
        finish()
        return
      }
      if (cancelled) return

      const width = container.clientWidth || window.innerWidth
      const height = container.clientHeight || window.innerHeight

      const canvas = document.createElement('canvas')
      canvas.setAttribute('aria-hidden', 'true')
      canvas.style.display = 'block'
      canvas.style.width = '100%'
      canvas.style.height = '100%'

      try {
        renderer = new THREE.WebGLRenderer({
          canvas,
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        })
      } catch {
        finish()
        return
      }

      if (!renderer || !renderer.getContext()) {
        renderer?.dispose()
        finish()
        return
      }

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping = THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.12
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFSoftShadowMap
      renderer.setClearColor(0x050810, 0)
      container.appendChild(canvas)

      const scene = new THREE.Scene()
      sceneRef = scene
      scene.fog = new THREE.FogExp2(0x060c17, 0.0042)

      camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 1600)
      camera.position.set(mode === 'landing' ? -34 : 34, 9.5, 186)
      camera.lookAt(0, 4, 8)

      // ── Lumière : nuit claire, directionnelle chaude + contre-jour froid ──
      const hemi = new THREE.HemisphereLight(0xb8ccff, 0x07111d, 0.72)
      scene.add(hemi)

      const keyLight = new THREE.DirectionalLight(0xffe6c7, 2.9)
      keyLight.position.set(38, 62, 120)
      keyLight.castShadow = true
      keyLight.shadow.mapSize.set(1024, 1024)
      keyLight.shadow.camera.near = 1
      keyLight.shadow.camera.far = 220
      keyLight.shadow.camera.left = -60
      keyLight.shadow.camera.right = 60
      keyLight.shadow.camera.top = 60
      keyLight.shadow.camera.bottom = -60
      keyLight.shadow.bias = -0.0004
      scene.add(keyLight)

      const rimLight = new THREE.DirectionalLight(0x83b8ff, 0.65)
      rimLight.position.set(-32, 20, -40)
      scene.add(rimLight)

      const std = (color: number, opts: import('three').MeshStandardMaterialParameters = {}) =>
        new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.18, ...opts })

      // ── Sol et piste ────────────────────────────────────────────────────
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(1600, 1600),
        std(0x07111c, { roughness: 1, metalness: 0 }),
      )
      ground.rotation.x = -Math.PI / 2
      ground.position.y = -0.08
      ground.receiveShadow = true
      scene.add(ground)

      const runway = new THREE.Mesh(
        new THREE.BoxGeometry(32, 0.1, 460),
        std(0x1a2433, { roughness: 0.9, metalness: 0.06 }),
      )
      runway.position.set(0, -0.03, -80)
      runway.receiveShadow = true
      scene.add(runway)

      const paintMat = std(0xdbe5f2, { roughness: 0.65, metalness: 0.05, emissive: 0x0b1220, emissiveIntensity: 0.1 })

      // Bande centrale (tirets)
      const dashGeo = new THREE.BoxGeometry(0.55, 0.03, 7.5)
      for (let z = 88; z > -292; z -= 18) {
        const dash = new THREE.Mesh(dashGeo, paintMat)
        dash.position.set(0, 0.045, z)
        dash.receiveShadow = true
        scene.add(dash)
      }

      // Lignes de bord de piste
      const edgeStripeGeo = new THREE.BoxGeometry(0.42, 0.03, 440)
      for (const x of [-15.2, 15.2]) {
        const stripe = new THREE.Mesh(edgeStripeGeo, paintMat)
        stripe.position.set(x, 0.045, -80)
        scene.add(stripe)
      }

      // Seuils de piste (touches de piano) aux deux extrémités
      const keyGeo = new THREE.BoxGeometry(1.4, 0.03, 15)
      for (const thresholdZ of [96, -256]) {
        for (let i = 0; i < 8; i++) {
          const x = -12.6 + i * 3.6
          const key = new THREE.Mesh(keyGeo, paintMat)
          key.position.set(x, 0.045, thresholdZ)
          key.receiveShadow = true
          scene.add(key)
        }
      }

      // Feux de bord de piste + feux axiaux
      const edgeLightGeo = new THREE.SphereGeometry(0.18, 8, 8)
      const edgeLightMat = new THREE.MeshBasicMaterial({ color: 0xffc46b, toneMapped: false })
      const centerLightMat = new THREE.MeshBasicMaterial({ color: 0xe7f0ff, toneMapped: false })
      for (let z = 118; z > -300; z -= 14) {
        for (const x of [-17, 17]) {
          const light = new THREE.Mesh(edgeLightGeo, edgeLightMat)
          light.position.set(x, 0.2, z)
          scene.add(light)
        }
        const centerLight = new THREE.Mesh(edgeLightGeo, centerLightMat)
        centerLight.scale.setScalar(0.8)
        centerLight.position.set(0, 0.18, z - 7)
        scene.add(centerLight)
      }

      // ── Tour de contrôle et bâtiments lointains ────────────────────────
      const tower = new THREE.Group()
      const towerBodyMat = std(0x0f1c2e, { roughness: 0.7, metalness: 0.25 })
      const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.4, 15, 20), towerBodyMat)
      towerBase.position.y = 7.5
      towerBase.castShadow = true
      tower.add(towerBase)

      const towerCab = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.1, 3.2, 20), towerBodyMat)
      towerCab.position.y = 16.7
      towerCab.castShadow = true
      tower.add(towerCab)

      const towerWindows = new THREE.Mesh(
        new THREE.CylinderGeometry(3.54, 3.54, 1.25, 20, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.82, toneMapped: false }),
      )
      towerWindows.position.y = 17.15
      tower.add(towerWindows)

      const towerRoof = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.5, 20), towerBodyMat)
      towerRoof.position.y = 18.5
      tower.add(towerRoof)

      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.2, 8), towerBodyMat)
      antenna.position.y = 20.8
      tower.add(antenna)

      beaconMat = new THREE.MeshBasicMaterial({ color: 0xff5c5c, toneMapped: false })
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), beaconMat)
      beacon.position.y = 23
      tower.add(beacon)

      tower.position.set(60, 0, 10)
      scene.add(tower)

      // Hangars / terminal en silhouette pour donner de la profondeur
      const buildingMat = std(0x0b1625, { roughness: 0.85, metalness: 0.1 })
      const hangarPositions = [
        [-42, 8, 28, 18, 10, 16],
        [-45, 5, -30, 16, 7, 22],
        [44, 6, -44, 24, 8, 18],
        [40, 4, 58, 16, 6, 14],
      ] as const
      for (const [x, y, z, w, h, d] of hangarPositions) {
        const hangar = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), buildingMat)
        hangar.position.set(x, y, z)
        hangar.castShadow = true
        hangar.receiveShadow = true
        scene.add(hangar)
      }

      // ── Étoiles discrètes ──────────────────────────────────────────────
      const starPositions = new Float32Array(260 * 3)
      for (let i = 0; i < 260; i++) {
        starPositions[i * 3] = (Math.random() - 0.5) * 760
        starPositions[i * 3 + 1] = 55 + Math.random() * 115
        starPositions[i * 3 + 2] = -260 + Math.random() * 360
      }
      const starGeo = new THREE.BufferGeometry()
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3))
      const stars = new THREE.Points(
        starGeo,
        new THREE.PointsMaterial({ color: 0xdbeafe, size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0.7, fog: false }),
      )
      scene.add(stars)

      // ── Appareil long-courrier (style A350 / B777) ─────────────────────
      const planeRootGroup = new THREE.Group()
      const model = new THREE.Group()
      planeModel = model

      const fuselageMat = std(0xe9eef5, { roughness: 0.3, metalness: 0.38 })
      const wingMat = std(0xc3cfdd, { roughness: 0.42, metalness: 0.3, side: THREE.DoubleSide })
      const darkMat = std(0x1e293b, { roughness: 0.5, metalness: 0.35 })
      const accentMat = std(0xf2a33c, { roughness: 0.32, metalness: 0.3, emissive: 0x9a5a10, emissiveIntensity: 0.22 })
      const engineMat = std(0x4a5769, { roughness: 0.38, metalness: 0.55 })

      // Fuselage (capsule le long de l'axe Z, nez vers -Z)
      const fuselage = new THREE.Mesh(new THREE.CapsuleGeometry(2.15, 29, 12, 28), fuselageMat)
      fuselage.rotation.x = Math.PI / 2
      fuselage.castShadow = true
      model.add(fuselage)

      // Bandes de livrée ambre sur les flancs
      const stripeGeo = new THREE.BoxGeometry(0.08, 0.34, 23)
      for (const side of [-1, 1]) {
        const stripe = new THREE.Mesh(stripeGeo, accentMat)
        stripe.position.set(side * 2.14, -0.25, -1.5)
        model.add(stripe)
      }

      // Hublots (InstancedMesh pour rester léger)
      const windowCountPerSide = 18
      const windowGeo = new THREE.BoxGeometry(0.06, 0.26, 0.36)
      const windowMat = new THREE.MeshBasicMaterial({ color: 0xffe2ad, toneMapped: false })
      const windows = new THREE.InstancedMesh(windowGeo, windowMat, windowCountPerSide * 2)
      const dummy = new THREE.Object3D()
      let windowIndex = 0
      for (const side of [-1, 1]) {
        for (let i = 0; i < windowCountPerSide; i++) {
          dummy.position.set(side * 2.14, 0.55, -11 + i * 1.16)
          dummy.updateMatrix()
          windows.setMatrixAt(windowIndex++, dummy.matrix)
        }
      }
      windows.instanceMatrix.needsUpdate = true
      model.add(windows)

      // Vitres du cockpit
      const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 1), darkMat)
      cockpit.position.set(0, 1.28, -15.1)
      cockpit.rotation.x = -0.28
      model.add(cockpit)
      for (const side of [-1, 1]) {
        const cockpitSide = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.42, 0.9), darkMat)
        cockpitSide.position.set(side * 0.86, 1.12, -15.5)
        cockpitSide.rotation.x = -0.28
        cockpitSide.rotation.y = side * 0.22
        model.add(cockpitSide)
      }

      // Ailes (profil extrudé, flèche vers l'arrière)
      const makeWingGeometry = (side: 1 | -1, pts: Array<[number, number]>, thickness: number) => {
        const ordered = side > 0 ? pts : pts.map(([x, y]) => [x * -1, y] as [number, number]).reverse()
        const shape = new THREE.Shape()
        shape.moveTo(ordered[0][0], ordered[0][1])
        for (let i = 1; i < ordered.length; i++) shape.lineTo(ordered[i][0], ordered[i][1])
        shape.closePath()
        const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false })
        geo.rotateX(-Math.PI / 2)
        return geo
      }

      const mainWingPts: Array<[number, number]> = [
        [0.4, 4.2],
        [17.2, -4.1],
        [17.2, -8.1],
        [0.4, -6.2],
      ]
      for (const side of [1, -1] as const) {
        const wing = new THREE.Mesh(makeWingGeometry(side, mainWingPts, 0.36), wingMat)
        wing.position.y = -0.3
        wing.castShadow = true
        model.add(wing)
      }

      const stabPts: Array<[number, number]> = [
        [0.2, 2],
        [7.2, -1.9],
        [7.2, -3.7],
        [0.2, -2.8],
      ]
      for (const side of [1, -1] as const) {
        const stab = new THREE.Mesh(makeWingGeometry(side, stabPts, 0.24), wingMat)
        stab.position.set(0, 0.55, 12.2)
        stab.castShadow = true
        model.add(stab)
      }

      // Dérive verticale
      const finShape = new THREE.Shape()
      finShape.moveTo(0, 0)
      finShape.lineTo(5.4, 0)
      finShape.lineTo(7.6, 9.2)
      finShape.lineTo(5.1, 9.2)
      finShape.closePath()
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.34, bevelEnabled: false })
      finGeo.rotateY(-Math.PI / 2)
      finGeo.translate(0.17, 0, 0)
      const fin = new THREE.Mesh(finGeo, wingMat)
      fin.position.set(0, 1.35, 12.4)
      fin.castShadow = true
      model.add(fin)

      const finAccent = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.75, 3.1), accentMat)
      finAccent.position.set(0, 10.35, 17.9)
      finAccent.rotation.x = -0.18
      model.add(finAccent)

      // Moteurs sous les ailes (biréacteur long-courrier)
      for (const side of [-1, 1]) {
        const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.08, 4.2, 22), engineMat)
        nacelle.rotation.x = Math.PI / 2
        nacelle.position.set(side * 6.6, -1.35, 0.9)
        nacelle.castShadow = true
        model.add(nacelle)

        const intake = new THREE.Mesh(
          new THREE.CylinderGeometry(0.84, 0.84, 0.16, 22),
          new THREE.MeshBasicMaterial({ color: 0x050a12 }),
        )
        intake.rotation.x = Math.PI / 2
        intake.position.set(side * 6.6, -1.35, -1.24)
        model.add(intake)

        const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.84, 0.8, 20), darkMat)
        exhaust.rotation.x = Math.PI / 2
        exhaust.position.set(side * 6.6, -1.35, 3.4)
        model.add(exhaust)

        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.25, 2.8), wingMat)
        pylon.position.set(side * 6.1, -0.35, 0.7)
        model.add(pylon)
      }

      // Train d'atterrissage
      const gear = new THREE.Group()
      gearGroup = gear
      const strutGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.4, 8)
      const wheelGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.36, 18)
      const wheelMat = std(0x141b26, { roughness: 0.8, metalness: 0.1 })

      for (const side of [-1, 1]) {
        const strut = new THREE.Mesh(strutGeo, darkMat)
        strut.position.set(side * 3.2, -1.9, 1.5)
        gear.add(strut)
        for (const offset of [-0.42, 0.42]) {
          const wheel = new THREE.Mesh(wheelGeo, wheelMat)
          wheel.rotation.z = Math.PI / 2
          wheel.position.set(side * 3.2 + offset, -3.1, 1.5)
          wheel.castShadow = true
          gear.add(wheel)
        }
      }

      const noseStrut = new THREE.Mesh(strutGeo, darkMat)
      noseStrut.position.set(0, -2.1, -11.2)
      gear.add(noseStrut)
      for (const side of [-0.32, 0.32]) {
        const noseWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16), wheelMat)
        noseWheel.rotation.z = Math.PI / 2
        noseWheel.position.set(side, -3.2, -11.2)
        noseWheel.castShadow = true
        gear.add(noseWheel)
      }
      model.add(gear)

      // Feux de navigation / phares d'atterrissage
      const navRed = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff5c5c, toneMapped: false }),
      )
      navRed.position.set(-17.2, -0.25, -4)
      model.add(navRed)
      const navGreen = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x5cff9d, toneMapped: false }),
      )
      navGreen.position.set(17.2, -0.25, -4)
      model.add(navGreen)

      // Orientation : décollage vers -Z, atterrissage face caméra (+Z)
      planeRootGroup.rotation.y = mode === 'landing' ? Math.PI : 0
      planeRootGroup.add(model)
      planeRoot = planeRootGroup
      scene.add(planeRootGroup)

      // ── Boucle d'animation ─────────────────────────────────────────────
      const clock = new THREE.Clock()
      let notifiedReady = false
      let notifiedCycle = false
      cycleStart = performance.now()

      const easeOutCubic = (u: number) => 1 - Math.pow(1 - u, 3)
      const clamp01 = (v: number) => Math.min(1, Math.max(0, v))

      const applyPose = (t: number) => {
        if (!planeRoot || !planeModel || !gearGroup) return
        if (mode === 'takeoff') {
          let z = 74
          let y = 3.6
          let pitch = 0

          if (t < 1.45) {
            z = 74
            // vibration légère au ralenti / début de roulage
            y = 3.6 + Math.sin(t * 36) * 0.025
          } else if (t < 3.9) {
            const u = clamp01((t - 1.45) / 2.45)
            z = 74 - 82 * Math.pow(u, 1.65)
            y = 3.6 + Math.sin(t * 42) * 0.02
            pitch = -0.005 * u
          } else if (t < 6.2) {
            const u = clamp01((t - 3.9) / 2.3)
            z = -8 - 95 * easeOutCubic(u)
            y = 3.6 + 27 * Math.pow(u, 1.35)
            pitch = 0.03 * (1 - u) + 0.24 * easeOutCubic(u)
          } else {
            const u = clamp01((t - 6.2) / 2.8)
            z = -103 - 145 * u
            y = 30.6 + 52 * u
            pitch = 0.24 - 0.05 * u
          }

          planeRoot.position.set(0, y, z)
          planeRoot.rotation.y = 0
          planeModel.rotation.x = pitch
          gearGroup.visible = y < 11
        } else {
          // Atterrissage : approche, arrondi, toucher, décélération
          let z = -220
          let y = 46
          let pitch = 0.08
          if (t < 1.55) {
            const u = clamp01(t / 1.55)
            z = -220 + 180 * u
            y = 3.6 + 42.4 * Math.pow(1 - u, 1.35)
            pitch = 0.09 - 0.04 * u
          } else if (t < 2.85) {
            const u = clamp01((t - 1.55) / 1.3)
            z = -40 + 58 * easeOutCubic(u)
            y = 3.6 + Math.sin(t * 42) * 0.02
            pitch = 0.05 * (1 - u) - 0.01 * u
          } else {
            z = 18
            y = 3.6
            pitch = -0.01
          }
          planeRoot.position.set(0, y, z)
          planeRoot.rotation.y = Math.PI
          planeModel.rotation.x = pitch
          gearGroup.visible = true
        }
      }

      const frame = () => {
        if (cancelled || !renderer || !camera || !sceneRef) return
        const dt = clock.getDelta()
        if (dt > 0.2) cycleStart = performance.now() - elapsed * 1000
        elapsed = (performance.now() - cycleStart) / 1000

        if (mode === 'takeoff' && elapsed >= LOOP_TAKEOFF) {
          cycleStart = performance.now()
          elapsed = 0
          if (!notifiedCycle) {
            notifiedCycle = true
            callbacksRef.current.onCycle?.()
          }
        } else if (elapsed < LOOP_TAKEOFF - 1) {
          notifiedCycle = false
        }

        const t = mode === 'landing' ? Math.min(elapsed, LANDING_DURATION) : elapsed
        applyPose(t)

        // Caméra légèrement vivante, sans jamais gêner la lecture de la scène
        const sway = Math.sin(elapsed * 0.35) * 0.7
        if (mode === 'landing') {
          camera.position.x = -34 + sway
          camera.position.y = 9.5 + Math.sin(elapsed * 0.4) * 0.14
          camera.lookAt(0, 3.8, -10 + Math.min(32, elapsed * 8))
        } else {
          camera.position.x = 34 + sway
          camera.position.y = 9.5 + Math.sin(elapsed * 0.4) * 0.14
          camera.lookAt(0, 3.6 + Math.min(12, elapsed * 0.9), 8 - Math.min(58, elapsed * 4.2))
        }

        if (beaconMat) {
          const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 2.6))
          beaconMat.color.setRGB(1, 0.32 * pulse, 0.32 * pulse)
        }

        renderer.render(sceneRef, camera)

        if (!notifiedReady) {
          notifiedReady = true
          callbacksRef.current.onReady?.()
        }
        raf = requestAnimationFrame(frame)
      }

      const handleResize = () => {
        if (!renderer || !camera) return
        const w = container.clientWidth || window.innerWidth
        const h = container.clientHeight || window.innerHeight
        if (w === 0 || h === 0) return
        renderer.setSize(w, h, false)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
      }

      resizeObserver = new ResizeObserver(handleResize)
      resizeObserver.observe(container)
      window.addEventListener('resize', handleResize)

      const cleanupResize = () => {
        window.removeEventListener('resize', handleResize)
        resizeObserver?.disconnect()
      }

      // premier rendu immédiat puis boucle
      applyPose(0)
      clock.start()
      frame()

      return cleanupResize
    }

    let cleanupResize: (() => void) | undefined
    void start().then((fn) => {
      cleanupResize = fn
    })

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      cleanupResize?.()
      try {
        if (sceneRef) {
          sceneRef.traverse((obj) => {
            const mesh = obj as import('three').Mesh
            if (mesh.geometry) mesh.geometry.dispose()
            const material = mesh.material as import('three').Material | import('three').Material[] | undefined
            if (Array.isArray(material)) material.forEach((m) => m.dispose())
            else material?.dispose()
          })
        }
        renderer?.dispose()
        renderer?.domElement.remove()
      } catch {
        /* nettoyage best-effort */
      }
      renderer = null
      camera = null
      sceneRef = null
      planeRoot = null
      planeModel = null
      gearGroup = null
      beaconMat = null
    }
  }, [mode])

  return <div ref={containerRef} className="flight-scene-3d absolute inset-0" aria-hidden="true" />
}
