/**
 * RITA 3D Mascot Stage (`mascot-3d.js`)
 * Neobrutalist 3D character of Rita with:
 *   - ONE seamless vertex-deformed flexible torso (zero seams or split segments!)
 *   - Grounded realistic posture (natural lateral hip Maya ∞, knee-driven shimmy,
 *     subtle fluid body wave without excessive forward/backward lean)
 *   - Festive Gold & Pink Coin Hip Scarf with jingling coins hugging the hips
 *   - Dual 2-joint flowing serpentine snake arms + friendly wave mode
 *   - Optional Web Audio synthesized Egyptian Maqsum Tabla beat (112 BPM) + 3D confetti
 */
(function () {
  "use strict";

  // =========================================================
  // WEB AUDIO EGYPTIAN MAQSUM TABLA SYNTH (112 BPM)
  // Pattern: DUM - TAK - ka - TAK - DUM - ka - TAK - ka
  // =========================================================
  function createTablaSynth(bpm) {
    let ctx = null;
    let timerId = null;
    let step = 0;
    let playing = false;

    const stepMs = (60 / bpm / 2) * 1000;
    const pattern = ["DUM", "TAK", "KA", "TAK", "DUM", "KA", "TAK", "KA"];

    function playDum(time) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(145, time);
      osc.frequency.exponentialRampToValueAtTime(62, time + 0.16);

      gain.gain.setValueAtTime(0.45, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.25);
    }

    function playTak(time, accent) {
      const vol = accent ? 0.26 : 0.11;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(accent ? 540 : 660, time);
      osc.frequency.exponentialRampToValueAtTime(accent ? 280 : 390, time + 0.055);

      gain.gain.setValueAtTime(vol, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.075);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 0.08);

      const bufSize = Math.floor(ctx.sampleRate * 0.04);
      const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.25));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = accent ? 2400 : 3400;
      filter.Q.value = 1.6;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(accent ? 0.22 : 0.09, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.04);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(time);
    }

    function tick() {
      if (!playing || !ctx) return;
      const now = ctx.currentTime + 0.01;
      const hit = pattern[step % pattern.length];
      if (hit === "DUM") playDum(now);
      else if (hit === "TAK") playTak(now, true);
      else playTak(now, false);
      step = (step + 1) % pattern.length;
    }

    return {
      start() {
        if (playing) return;
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!ctx) ctx = new AudioCtx();
        if (ctx.state === "suspended") ctx.resume();
        playing = true;
        step = 0;
        tick();
        timerId = window.setInterval(tick, stepMs);
      },
      stop() {
        playing = false;
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      },
      isPlaying() {
        return playing;
      },
    };
  }

  function initRitaMascot3D() {
    const container = document.getElementById("rita-mascot-canvas-box");
    if (!container || typeof window.THREE === "undefined") return;

    const THREE = window.THREE;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const BPM = 112;
    const BEAT_RAD = (BPM / 60) * Math.PI * 2;
    const tabla = createTablaSynth(BPM);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0.08, 1.88, 8.2);
    camera.lookAt(0, 1.24, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    // Bright crisp directional + ambient lighting
    const ambient = new THREE.AmbientLight(0xffffff, 0.88);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.45);
    keyLight.position.set(4, 7, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffc900, 0.22);
    rimLight.position.set(-5, 3, -4);
    scene.add(rimLight);

    // Flat Neobrutalist materials
    const matInk = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const matOutline = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.BackSide,
    });
    const matWhite = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const matVisor = new THREE.MeshBasicMaterial({ color: 0x0d0f13 });
    const matEye = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const matYellow = new THREE.MeshLambertMaterial({ color: 0xffc900 });
    const matTeal = new THREE.MeshLambertMaterial({ color: 0x23a094 });
    const matPink = new THREE.MeshLambertMaterial({ color: 0xff90e8 });
    const matPeriwinkle = new THREE.MeshLambertMaterial({ color: 0x90a8ed });

    function makeOutlinedMesh(geometry, material, outlineScale) {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      group.add(mesh);

      const outline = new THREE.Mesh(geometry, matOutline);
      const s = outlineScale || 1.07;
      outline.scale.set(s, s, s);
      group.add(outline);
      return group;
    }

    function addEdges(parent, geometry, color) {
      const edges = new THREE.EdgesGeometry(geometry, 28);
      const line = new THREE.LineSegments(
        edges,
        new THREE.LineBasicMaterial({ color: color || 0x000000 })
      );
      parent.add(line);
      return line;
    }

    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Chunky Neobrutalist Pedestal
    const pedestalGroup = new THREE.Group();
    const baseGeo = new THREE.BoxGeometry(3.2, 0.34, 2.6);
    const baseMesh = new THREE.Mesh(baseGeo, matYellow);
    baseMesh.position.y = -0.17;
    pedestalGroup.add(baseMesh);
    addEdges(baseMesh, baseGeo, 0x000000);

    const baseShadowGeo = new THREE.BoxGeometry(3.2, 0.34, 2.6);
    const baseShadow = new THREE.Mesh(baseShadowGeo, matInk);
    baseShadow.position.set(0.16, -0.25, -0.14);
    pedestalGroup.add(baseShadow);

    const tileGeo = new THREE.BoxGeometry(0.52, 0.06, 0.52);
    const tilePink = new THREE.Mesh(tileGeo, matPink);
    tilePink.position.set(-1.14, 0.03, 0.88);
    addEdges(tilePink, tileGeo, 0x000000);
    pedestalGroup.add(tilePink);

    const tilePeri = new THREE.Mesh(tileGeo, matPeriwinkle);
    tilePeri.position.set(1.14, 0.03, -0.84);
    addEdges(tilePeri, tileGeo, 0x000000);
    pedestalGroup.add(tilePeri);

    stageGroup.add(pedestalGroup);

    // Dynamic contact shadow
    const contactShadowGeo = new THREE.CircleGeometry(0.78, 28);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.24,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.015;
    stageGroup.add(contactShadow);

    // =========================================================
    // FESTIVE 3D CONFETTI (Orbits cleanly outside Rita's face!)
    // =========================================================
    const confettiGroup = new THREE.Group();
    stageGroup.add(confettiGroup);
    const confettiPieces = [];
    const confettiMats = [matYellow, matPink, matTeal, matPeriwinkle];
    const confettiGeo = new THREE.BoxGeometry(0.13, 0.13, 0.03);

    for (let i = 0; i < 28; i++) {
      const piece = new THREE.Mesh(confettiGeo, confettiMats[i % confettiMats.length]);
      addEdges(piece, confettiGeo, 0x000000);
      const angle = (i / 28) * Math.PI * 2;
      const radius = 1.68 + (i % 4) * 0.22;
      const baseY = 0.45 + (i % 7) * 0.42;
      piece.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      confettiGroup.add(piece);
      confettiPieces.push({
        mesh: piece,
        angle,
        radius,
        speed: 0.48 + (i % 4) * 0.14,
        fallSpeed: 0.38 + (i % 3) * 0.14,
        phase: i * 0.77,
        rotSpeedX: 2.0 + (i % 3),
        rotSpeedY: 1.6 + (i % 4),
      });
    }

    // =========================================================
    // RITA SEAMLESS FLEXIBLE CHARACTER RIG
    // =========================================================
    const ritaRoot = new THREE.Group();
    stageGroup.add(ritaRoot);

    // Articulated Legs with grounded feet + knee bend for authentic shimmy
    function createLeg(xPos) {
      const legPivot = new THREE.Group();
      legPivot.position.set(xPos, 0.5, 0);

      const thighGeo = new THREE.CylinderGeometry(0.125, 0.13, 0.24, 16);
      const thigh = makeOutlinedMesh(thighGeo, matWhite, 1.12);
      thigh.position.y = -0.12;
      legPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.22, 0);
      legPivot.add(kneePivot);

      const shinGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.18, 16);
      const shin = makeOutlinedMesh(shinGeo, matWhite, 1.12);
      shin.position.y = -0.07;
      kneePivot.add(shin);

      const shoeGeo = new THREE.BoxGeometry(0.32, 0.17, 0.46);
      const shoe = makeOutlinedMesh(shoeGeo, matPeriwinkle, 1.1);
      shoe.position.set(0, -0.19, 0.08);
      addEdges(shoe.children[0], shoeGeo, 0x000000);
      kneePivot.add(shoe);

      return { legPivot, kneePivot };
    }

    const leftLegObj = createLeg(-0.3);
    const rightLegObj = createLeg(0.3);
    ritaRoot.add(leftLegObj.legPivot);
    ritaRoot.add(rightLegObj.legPivot);

    // --- ONE SEAMLESS FLEXIBLE TORSO MESH (Real-Time Vertex Spine Bending!) ---
    // Height = 0.84, centered at y = 0.90 (spans y = 0.48 hips to y = 1.32 shoulders)
    const TORSO_H = 0.84;
    const TORSO_BASE_Y = 0.48;
    const torsoContainer = new THREE.Group();
    torsoContainer.position.set(0, TORSO_BASE_Y, 0);
    ritaRoot.add(torsoContainer);

    function buildSeamlessTorsoGeometry(scaleRadial, extraH) {
      const h = TORSO_H + (extraH || 0);
      const geo = new THREE.CylinderGeometry(0.46, 0.53, h, 32, 24, false);
      // Shift bottom to y = 0 so local y in [0, h]
      geo.translate(0, h / 2 - (extraH ? extraH / 2 : 0), 0);

      // Gentle anatomical hourglass waist contour (subtle & cute!)
      const pos = geo.attributes.position;
      const base = new Float32Array(pos.array.length);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const u = THREE.MathUtils.clamp(vy / TORSO_H, 0, 1);
        // Subtle sleek waist taper around u = 0.48
        const waistPinch = 1 - 0.09 * Math.sin(u * Math.PI);
        const s = waistPinch * (scaleRadial || 1.0);
        const nx = vx * s;
        const nz = vz * s;
        pos.setXYZ(i, nx, vy, nz);
        base[i * 3] = nx;
        base[i * 3 + 1] = vy;
        base[i * 3 + 2] = nz;
      }
      geo.computeVertexNormals();
      return { geo, base };
    }

    const mainTorsoData = buildSeamlessTorsoGeometry(1.0, 0);
    const outlineTorsoData = buildSeamlessTorsoGeometry(1.072, 0.055);

    const torsoMesh = new THREE.Mesh(mainTorsoData.geo, matTeal);
    const torsoOutlineMesh = new THREE.Mesh(outlineTorsoData.geo, matOutline);
    torsoContainer.add(torsoMesh);
    torsoContainer.add(torsoOutlineMesh);

    // Helper: evaluate the EXACT continuous spine curve at u in [0, 1]
    // Guarantees the hip scarf, chest badge, arms, and head stay 100% glued to the torso!
    function evalSpine(u, state) {
      // Smooth S-curve weight: 0 at hips -> 1 at shoulders
      const s = u * u * (3 - 2 * u);
      const midBell = Math.sin(u * Math.PI); // peaks at waist (u = 0.5)

      // Lateral X curve (hips glide cleanly side-to-side, upper torso counter-balances!)
      const x =
        state.hipX * (1 - s) +
        state.chestX * s +
        state.waistWaveX * midBell;

      // Subtle, realistic front-back Z curve (NEVER excessive backward lean!)
      const z =
        state.hipZ * (1 - s) +
        state.chestZ * s +
        state.waistWaveZ * midBell;

      // Smooth twist around Y axis
      const twistY = state.hipTwistY * (1 - s) + state.chestTwistY * s;

      // Gentle lateral tilt (Z rotation) derived from hip tilt -> stabilized chest
      const tiltZ = state.hipTiltZ * (1 - s) + state.chestTiltZ * s;

      // Very subtle realistic pitch (X rotation)
      const pitchX = state.hipPitchX * (1 - s) + state.chestPitchX * s;

      return { x, z, twistY, tiltZ, pitchX };
    }

    function deformTorsoMesh(data, state) {
      const pos = data.geo.attributes.position;
      const base = data.base;
      for (let i = 0; i < pos.count; i++) {
        const bx = base[i * 3];
        const by = base[i * 3 + 1];
        const bz = base[i * 3 + 2];
        const u = THREE.MathUtils.clamp(by / TORSO_H, 0, 1);
        const sp = evalSpine(u, state);

        // Rotate horizontal cross-section by twistY
        const cosY = Math.cos(sp.twistY);
        const sinY = Math.sin(sp.twistY);
        const rx = bx * cosY + bz * sinY;
        const rz = -bx * sinY + bz * cosY;

        // Apply subtle local hip/waist tilt around Z and tiny pitch around X
        const tiltOffsetY = rx * Math.sin(sp.tiltZ) - rz * Math.sin(sp.pitchX);
        const fx = rx * Math.cos(sp.tiltZ) + sp.x;
        const fy = by + tiltOffsetY;
        const fz = rz * Math.cos(sp.pitchX) + sp.z;

        pos.setXYZ(i, fx, fy, fz);
      }
      pos.needsUpdate = true;
      data.geo.computeVertexNormals();
    }

    // --- HIP SCARF ANCHOR (glued cleanly to u = 0.14 on the seamless torso!) ---
    const hipScarfAnchor = new THREE.Group();
    torsoContainer.add(hipScarfAnchor);

    const sashGeo = new THREE.TorusGeometry(0.51, 0.068, 12, 28);
    const sashMesh = makeOutlinedMesh(sashGeo, matPink, 1.06);
    sashMesh.rotation.x = Math.PI / 2;
    hipScarfAnchor.add(sashMesh);

    const coinPivots = [];
    const coinGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.026, 12);
    const numCoins = 14;
    for (let i = 0; i < numCoins; i++) {
      const a = (i / numCoins) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(a) * 0.545, -0.04, Math.sin(a) * 0.545);
      pivot.rotation.y = -a + Math.PI / 2;

      const coin = makeOutlinedMesh(coinGeo, matYellow, 1.15);
      coin.rotation.x = Math.PI / 2;
      coin.position.y = -0.1;
      pivot.add(coin);

      hipScarfAnchor.add(pivot);
      coinPivots.push({ pivot, angle: a });
    }

    // --- UPPER BODY ANCHOR (glued cleanly to u = 0.88 of seamless torso!) ---
    const upperBodyAnchor = new THREE.Group();
    torsoContainer.add(upperBodyAnchor);

    // Chest badge (glued flush on front of upper chest)
    const badgeGeo = new THREE.BoxGeometry(0.48, 0.24, 0.13);
    const badge = new THREE.Mesh(badgeGeo, matYellow);
    badge.position.set(0, -0.14, 0.42);
    addEdges(badge, badgeGeo, 0x000000);
    upperBodyAnchor.add(badge);

    const dotGeo = new THREE.BoxGeometry(0.072, 0.072, 0.045);
    [-0.125, 0, 0.125].forEach((dx, idx) => {
      const mat = idx === 0 ? matPink : idx === 1 ? matInk : matWhite;
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.position.set(dx, -0.14, 0.49);
      upperBodyAnchor.add(dot);
    });

    // --- LEFT ARM (2-Joint Articulated Snake Arm) ---
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.5, -0.06, 0.04);
    upperBodyAnchor.add(leftArmPivot);

    const upperArmGeo = new THREE.CylinderGeometry(0.098, 0.098, 0.38, 14);
    const leftUpperMesh = makeOutlinedMesh(upperArmGeo, matWhite, 1.13);
    leftUpperMesh.position.y = -0.17;
    leftArmPivot.add(leftUpperMesh);

    const leftForearmPivot = new THREE.Group();
    leftForearmPivot.position.set(0, -0.36, 0);
    leftArmPivot.add(leftForearmPivot);

    const forearmGeo = new THREE.CylinderGeometry(0.09, 0.092, 0.32, 14);
    const leftForearmMesh = makeOutlinedMesh(forearmGeo, matWhite, 1.13);
    leftForearmMesh.position.y = -0.14;
    leftForearmPivot.add(leftForearmMesh);

    const handBallGeo = new THREE.SphereGeometry(0.14, 16, 16);
    const leftHand = makeOutlinedMesh(handBallGeo, matYellow, 1.13);
    leftHand.position.y = -0.33;
    leftForearmPivot.add(leftHand);

    const bangleGeo = new THREE.TorusGeometry(0.112, 0.026, 10, 18);
    const leftBangle = new THREE.Mesh(bangleGeo, matPink);
    leftBangle.rotation.x = Math.PI / 2;
    leftBangle.position.y = -0.24;
    leftForearmPivot.add(leftBangle);

    // --- RIGHT ARM (2-Joint Articulated Snake Arm + Friendly Wave) ---
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.5, -0.06, 0.1);
    upperBodyAnchor.add(rightArmPivot);

    const rightUpperMesh = makeOutlinedMesh(upperArmGeo, matWhite, 1.13);
    rightUpperMesh.position.y = 0.19;
    rightArmPivot.add(rightUpperMesh);

    const rightForearmPivot = new THREE.Group();
    rightForearmPivot.position.set(0, 0.38, 0);
    rightArmPivot.add(rightForearmPivot);

    const rightForearmMesh = makeOutlinedMesh(forearmGeo, matWhite, 1.13);
    rightForearmMesh.position.y = 0.14;
    rightForearmPivot.add(rightForearmMesh);

    const rightBangle = new THREE.Mesh(bangleGeo, matPink);
    rightBangle.rotation.x = Math.PI / 2;
    rightBangle.position.y = 0.24;
    rightForearmPivot.add(rightBangle);

    const palmGeo = new THREE.BoxGeometry(0.27, 0.27, 0.14);
    const rightHand = makeOutlinedMesh(palmGeo, matYellow, 1.12);
    rightHand.position.y = 0.34;
    addEdges(rightHand.children[0], palmGeo, 0x000000);
    rightForearmPivot.add(rightHand);

    const fingerGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.17, 10);
    [-0.078, 0, 0.078].forEach((fx) => {
      const f = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
      f.position.set(fx, 0.51, 0);
      rightForearmPivot.add(f);
    });
    const thumb = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
    thumb.position.set(-0.155, 0.36, 0);
    thumb.rotation.z = 0.72;
    rightForearmPivot.add(thumb);

    // =========================================================
    // RITA SIGNATURE SPEECH-BUBBLE HEAD (Gracefully stabilized!)
    // =========================================================
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.64, 0);
    headPivot.scale.set(0.84, 0.84, 0.84);
    upperBodyAnchor.add(headPivot);

    function createRoundedRectShape(w, h, r, withTail) {
      const s = new THREE.Shape();
      const hw = w / 2;
      const hh = h / 2;
      s.moveTo(-hw + r, -hh);
      if (withTail) {
        s.lineTo(-hw + 0.18, -hh);
        s.lineTo(-hw - 0.16, -hh - 0.28);
        s.lineTo(-hw + 0.56, -hh);
      }
      s.lineTo(hw - r, -hh);
      s.quadraticCurveTo(hw, -hh, hw, -hh + r);
      s.lineTo(hw, hh - r);
      s.quadraticCurveTo(hw, hh, hw - r, hh);
      s.lineTo(-hw + r, hh);
      s.quadraticCurveTo(-hw, hh, -hw, hh - r);
      s.lineTo(-hw, -hh + r);
      s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
      return s;
    }

    const headShape = createRoundedRectShape(1.92, 1.38, 0.52, true);
    const headGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.14,
      bevelSegments: 5,
      curveSegments: 18,
    });
    headGeo.center();

    const headShell = makeOutlinedMesh(headGeo, matWhite, 1.055);
    headPivot.add(headShell);

    const visorShape = createRoundedRectShape(1.42, 0.88, 0.34, false);
    const visorGeo = new THREE.ExtrudeGeometry(visorShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 14,
    });
    visorGeo.center();
    const visorMesh = new THREE.Mesh(visorGeo, matVisor);
    visorMesh.position.set(0, 0.05, 0.49);
    headPivot.add(visorMesh);

    function createEye(xPos) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(xPos, 0.06, 0.56);
      const pillGeo = new THREE.CapsuleGeometry
        ? new THREE.CapsuleGeometry(0.11, 0.2, 8, 14)
        : new THREE.CylinderGeometry(0.11, 0.11, 0.34, 14);
      const eyeMesh = new THREE.Mesh(pillGeo, matEye);
      eyeGroup.add(eyeMesh);
      return eyeGroup;
    }

    const leftEye = createEye(-0.3);
    const rightEye = createEye(0.3);
    headPivot.add(leftEye);
    headPivot.add(rightEye);

    const sparksGroup = new THREE.Group();
    sparksGroup.position.set(0.84, 0.82, 0.1);
    headPivot.add(sparksGroup);

    const sparkGeo1 = new THREE.CylinderGeometry(0.065, 0.065, 0.36, 12);
    const spark1 = makeOutlinedMesh(sparkGeo1, matYellow, 1.24);
    spark1.position.set(-0.08, 0.14, 0);
    spark1.rotation.z = -0.25;
    sparksGroup.add(spark1);

    const sparkGeo2 = new THREE.CylinderGeometry(0.065, 0.065, 0.32, 12);
    const spark2 = makeOutlinedMesh(sparkGeo2, matPink, 1.24);
    spark2.position.set(0.24, -0.02, 0);
    spark2.rotation.z = -0.82;
    sparksGroup.add(spark2);

    // =========================================================
    // INTERACTION & CELEBRATION STATE
    // =========================================================
    let targetRotY = -0.1;
    let currentRotY = -0.1;
    let mouseNormX = 0;
    let mouseNormY = 0;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartRot = 0;

    let bellyDanceActive = true;
    let danceBlend = 1.0;
    let waveBoost = 0;
    let jumpBoost = 0;
    let spinRemaining = 0;

    const btnDance = document.getElementById("btn-mascot-bellydance");
    const btnTabla = document.getElementById("btn-mascot-tabla");
    const btnWave = document.getElementById("btn-mascot-wave");
    const btnJump = document.getElementById("btn-mascot-jump");
    const btnSpin = document.getElementById("btn-mascot-spin");
    const statusText = document.getElementById("mascot-status-text");

    function syncDanceUI() {
      if (btnDance) {
        btnDance.setAttribute("aria-pressed", String(bellyDanceActive));
        btnDance.classList.toggle("is-active", bellyDanceActive);
      }
      if (statusText) {
        statusText.textContent = bellyDanceActive
          ? "💃 احتفال نجاح المناقشة!"
          : "ريتا جاهزة للمناقشة";
      }
      hipScarfAnchor.visible = bellyDanceActive || danceBlend > 0.05;
      confettiGroup.visible = bellyDanceActive || danceBlend > 0.05;
      leftBangle.visible = bellyDanceActive || danceBlend > 0.05;
      rightBangle.visible = bellyDanceActive || danceBlend > 0.05;
    }

    function syncTablaUI() {
      const on = tabla.isPlaying();
      if (btnTabla) {
        btnTabla.setAttribute("aria-pressed", String(on));
        btnTabla.classList.toggle("is-active", on);
        const span = btnTabla.querySelector("span");
        if (span) span.textContent = on ? "إيقاف الطبلة" : "إيقاع الطبلة";
      }
    }

    if (btnDance) {
      btnDance.addEventListener("click", () => {
        bellyDanceActive = !bellyDanceActive;
        if (!bellyDanceActive && tabla.isPlaying()) {
          tabla.stop();
          syncTablaUI();
        }
        syncDanceUI();
      });
    }

    if (btnTabla) {
      btnTabla.addEventListener("click", () => {
        if (tabla.isPlaying()) {
          tabla.stop();
        } else {
          if (!bellyDanceActive) {
            bellyDanceActive = true;
            syncDanceUI();
          }
          tabla.start();
        }
        syncTablaUI();
      });
    }

    if (btnWave) {
      btnWave.addEventListener("click", () => {
        bellyDanceActive = false;
        if (tabla.isPlaying()) {
          tabla.stop();
          syncTablaUI();
        }
        syncDanceUI();
        waveBoost = 1.0;
      });
    }

    if (btnJump) {
      btnJump.addEventListener("click", () => {
        jumpBoost = 1.0;
      });
    }

    if (btnSpin) {
      btnSpin.addEventListener("click", () => {
        spinRemaining = Math.PI * 2;
      });
    }

    syncDanceUI();
    syncTablaUI();

    // Drag to rotate + click to celebrate spin
    let movedDuringPointer = false;
    renderer.domElement.addEventListener("pointerdown", (e) => {
      isDragging = true;
      movedDuringPointer = false;
      dragStartX = e.clientX;
      dragStartRot = targetRotY;
      renderer.domElement.setPointerCapture(e.pointerId);
    });

    renderer.domElement.addEventListener("pointermove", (e) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouseNormX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNormY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);

      if (isDragging) {
        const dx = e.clientX - dragStartX;
        if (Math.abs(dx) > 4) movedDuringPointer = true;
        targetRotY = dragStartRot + dx * 0.012;
      }
    });

    renderer.domElement.addEventListener("pointerup", (e) => {
      if (isDragging && !movedDuringPointer) {
        if (bellyDanceActive) {
          spinRemaining = Math.PI * 2;
          jumpBoost = 0.4;
        } else {
          waveBoost = 1.0;
          jumpBoost = 0.7;
        }
      }
      isDragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch (_) {}
    });

    renderer.domElement.addEventListener("pointerleave", () => {
      isDragging = false;
    });

    function handleResize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    }
    window.addEventListener("resize", handleResize);

    function smoothBump(phasePos, center, halfWidth) {
      let d = Math.abs(phasePos - center);
      if (d > 2) d = 4 - d;
      const x = Math.max(0, 1 - d / halfWidth);
      return x * x * (3 - 2 * x);
    }

    // Reusable spine state object (zero GC per frame)
    const spineState = {
      hipX: 0,
      hipZ: 0,
      hipTwistY: 0,
      hipTiltZ: 0,
      hipPitchX: 0,
      waistWaveX: 0,
      waistWaveZ: 0,
      chestX: 0,
      chestZ: 0,
      chestTwistY: 0,
      chestTiltZ: 0,
      chestPitchX: 0,
    };

    const clock = new THREE.Clock();
    let blinkTimer = 2.4;
    let blinkProgress = 0;

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      if (reducedMotion) {
        deformTorsoMesh(mainTorsoData, spineState);
        deformTorsoMesh(outlineTorsoData, spineState);
        upperBodyAnchor.position.set(0, TORSO_H * 0.88, 0);
        hipScarfAnchor.position.set(0, TORSO_H * 0.14, 0);
        rightArmPivot.rotation.z = -0.35;
        rightForearmPivot.rotation.z = 0.25;
        stageGroup.rotation.y = currentRotY;
        renderer.render(scene, camera);
        return;
      }

      const targetBlend = bellyDanceActive ? 1.0 : 0.0;
      danceBlend += (targetBlend - danceBlend) * Math.min(1, dt * 4.5);
      const b = danceBlend;
      const invB = 1 - b;

      hipScarfAnchor.visible = b > 0.04;
      confettiGroup.visible = b > 0.04;
      leftBangle.visible = b > 0.04;
      rightBangle.visible = b > 0.04;

      if (spinRemaining > 0.01) {
        const step = Math.min(spinRemaining, dt * 6.8);
        targetRotY += step;
        spinRemaining -= step;
      }
      currentRotY += (targetRotY - currentRotY) * Math.min(1, dt * 8);
      stageGroup.rotation.y = currentRotY;

      waveBoost = Math.max(0, waveBoost - dt * 0.55);
      jumpBoost = Math.max(0, jumpBoost - dt * 1.15);

      // =====================================================
      // REALISTIC, GROUNDED BELLY-DANCE CHOREOGRAPHY (112 BPM)
      // Focused on smooth lateral hip isolations, figure-8 Maya,
      // crisp knee-driven shimmy, and subtle natural waist curve
      // (ZERO exaggerated front/back rocking!)
      // =====================================================
      const beat = t * (BEAT_RAD / 2);
      const cycle = (t / 4.0) % 4;

      const wMaya = smoothBump(cycle, 0.5, 0.95); // Silky lateral Maya Figure-8 (∞)
      const wShimmy = smoothBump(cycle, 1.5, 0.85); // Tight crisp Egyptian Shimmy
      const wSway = smoothBump(cycle, 2.5, 0.95); // Fluid S-curve Ribcage/Waist Glide
      const wAccent = smoothBump(cycle, 3.5, 0.9); // Crisp Rhythmic Hip Drops

      // 1) Grounded vertical groove (feet stay firmly planted in belly dance!)
      const normalHop = Math.abs(Math.sin(t * 3.4)) * 0.3;
      const danceGroove = Math.sin(beat * 2) * 0.025 + wAccent * Math.max(0, Math.sin(beat * 2)) * 0.03;
      const extraHop = Math.sin(jumpBoost * Math.PI) * 0.5;
      const rootY = invB * normalHop + b * danceGroove + extraHop;
      ritaRoot.position.y = rootY;

      const squash = 1 - invB * Math.max(0, 0.14 - Math.abs(Math.sin(t * 3.4))) * 0.48;
      const stretch = 1 + Math.max(0, rootY) * 0.05;
      ritaRoot.scale.set(2 - stretch, squash * stretch, 2 - stretch);

      const shadowScale = Math.max(0.64, 1 - Math.max(0, rootY) * 0.4);
      contactShadow.scale.set(shadowScale, shadowScale, 1);
      contactShadowMat.opacity = 0.25 * shadowScale;

      // 2) Compute realistic continuous spine curve parameters
      const shimmyOsc = Math.sin(t * 26.0);

      // Lateral hip glides (the star of Raqs Sharqi!)
      const hipX =
        wMaya * Math.sin(beat) * 0.165 +
        wShimmy * Math.sin(beat * 0.7) * 0.07 +
        wSway * Math.sin(beat * 0.9) * 0.12 +
        wAccent * Math.sin(beat) * 0.15;

      // Very subtle, natural horizontal Z arc for true Maya ∞ (tiny ±0.045, never leans back!)
      const hipZ =
        wMaya * Math.sin(beat * 2) * 0.045 +
        wSway * Math.sin(beat * 1.4 - 1.2) * 0.035;

      // Realistic hip twist & drop
      const hipTwistY =
        wMaya * Math.sin(beat) * 0.26 +
        wShimmy * shimmyOsc * 0.22 +
        wSway * Math.cos(beat * 0.9) * 0.16 +
        wAccent * Math.cos(beat) * 0.22;

      const hipTiltZ =
        wMaya * Math.cos(beat) * 0.16 +
        wShimmy * shimmyOsc * 0.075 +
        wAccent * Math.sin(beat * 2) * 0.2;

      // Tiny natural pelvic tuck (max ±0.055 rad — upright & realistic!)
      const hipPitchX = wSway * Math.sin(beat * 1.4 - 1.0) * 0.055;

      // Upper chest counter-isolation (stays poised & centered over feet!)
      const chestX =
        -hipX * 0.25 + wSway * Math.sin(beat * 0.9 - 1.1) * 0.07;
      const chestZ = wSway * Math.sin(beat * 1.4) * 0.025;
      const chestTwistY = -hipTwistY * 0.22 + Math.sin(beat * 0.65) * 0.08;
      const chestTiltZ = -hipTiltZ * 0.28 + Math.sin(beat * 0.8) * 0.045;
      const chestPitchX = wSway * Math.sin(beat * 1.4) * 0.035;

      // Supple waist S-curve wave (middle belly ripples smoothly without detaching!)
      const waistWaveX =
        Math.sin(beat - 0.85) * 0.065 * (wMaya + wSway * 1.15);
      const waistWaveZ = wSway * Math.sin(beat * 1.4 - 0.55) * 0.03;

      spineState.hipX = b * hipX;
      spineState.hipZ = b * hipZ;
      spineState.hipTwistY = b * hipTwistY;
      spineState.hipTiltZ = b * hipTiltZ;
      spineState.hipPitchX = b * hipPitchX;
      spineState.waistWaveX = b * waistWaveX;
      spineState.waistWaveZ = b * waistWaveZ;
      spineState.chestX = b * chestX;
      spineState.chestZ = b * chestZ;
      spineState.chestTwistY = b * chestTwistY;
      spineState.chestTiltZ = b * chestTiltZ;
      spineState.chestPitchX = b * chestPitchX;

      // 3) Deform the ONE seamless torso + outline smoothly!
      deformTorsoMesh(mainTorsoData, spineState);
      deformTorsoMesh(outlineTorsoData, spineState);

      // 4) Glue Hip Scarf tightly to lower torso (u = 0.14)
      const hipSp = evalSpine(0.14, spineState);
      hipScarfAnchor.position.set(hipSp.x, TORSO_H * 0.14, hipSp.z);
      hipScarfAnchor.rotation.set(hipSp.pitchX, hipSp.twistY, hipSp.tiltZ);

      if (hipScarfAnchor.visible) {
        const energy = 0.2 + wShimmy * 0.55 + wAccent * 0.35 + Math.abs(hipTiltZ) * 1.2;
        for (let i = 0; i < coinPivots.length; i++) {
          const cp = coinPivots[i];
          cp.pivot.rotation.x =
            0.16 +
            energy * 0.42 +
            Math.sin(t * 24 + cp.angle * 3) * (0.12 + wShimmy * 0.32);
        }
      }

      // 5) Glue Upper Body (Chest Badge + Arms + Head) tightly to top of torso (u = 0.88)
      const topSp = evalSpine(0.88, spineState);
      upperBodyAnchor.position.set(topSp.x, TORSO_H * 0.88, topSp.z);
      upperBodyAnchor.rotation.set(topSp.pitchX, topSp.twistY, topSp.tiltZ);

      // 6) Grounded Knee-Driven Shimmy Legs (Subtle realistic alternating bend!)
      const danceLeftLegX = Math.sin(beat) * 0.08 + wShimmy * shimmyOsc * 0.11;
      const danceRightLegX = -Math.sin(beat) * 0.08 - wShimmy * shimmyOsc * 0.11;
      const normalLeftLegX = Math.sin(t * 3.4) * 0.18;
      const normalRightLegX = -Math.sin(t * 3.4) * 0.18;

      leftLegObj.legPivot.rotation.x = invB * normalLeftLegX + b * danceLeftLegX;
      rightLegObj.legPivot.rotation.x = invB * normalRightLegX + b * danceRightLegX;
      leftLegObj.kneePivot.rotation.x = b * Math.max(0, -danceLeftLegX * 1.3);
      rightLegObj.kneePivot.rotation.x = b * Math.max(0, -danceRightLegX * 1.3);

      // 7) Silky 2-Joint Serpentine Snake Arms
      const normLeftArmZ = 0.42 + Math.sin(t * 3.4 + 0.6) * 0.14;
      const normLeftForeZ = 0.08;

      const overheadLift = wShimmy * 0.78 + wSway * 0.42;
      const danceLeftArmZ =
        -1.52 - overheadLift * 0.68 + Math.sin(beat * 1.1) * 0.38;
      const danceLeftArmX = 0.2 + Math.cos(beat * 1.1) * 0.18;
      const danceLeftForeZ =
        -0.52 - overheadLift * 0.42 + Math.sin(beat * 1.1 - 1.1) * 0.56;
      const danceLeftForeX = Math.sin(beat * 1.1 - 0.8) * 0.2;

      leftArmPivot.rotation.z = invB * normLeftArmZ + b * danceLeftArmZ;
      leftArmPivot.rotation.x = b * danceLeftArmX;
      leftForearmPivot.rotation.z = invB * normLeftForeZ + b * danceLeftForeZ;
      leftForearmPivot.rotation.x = b * danceLeftForeX;

      const waveSpeed = 7.2 + waveBoost * 5.0;
      const waveAmp = 0.3 + waveBoost * 0.18;
      const normRightArmZ = -0.68 + Math.sin(t * waveSpeed) * (waveAmp * 0.48);
      const normRightArmX = 0.22;
      const normRightForeZ = 0.32 + Math.sin(t * waveSpeed - 0.5) * waveAmp;

      const danceRightArmZ =
        -0.86 + overheadLift * 0.38 + Math.sin(beat * 1.1 + Math.PI * 0.75) * 0.4;
      const danceRightArmX = 0.22 + Math.sin(beat * 1.1 + 0.5) * 0.18;
      const danceRightForeZ =
        0.54 + overheadLift * 0.32 + Math.sin(beat * 1.1 + Math.PI * 0.75 - 1.1) * 0.56;
      const danceRightForeX = Math.cos(beat * 1.1) * 0.18;

      rightArmPivot.rotation.z = invB * normRightArmZ + b * danceRightArmZ;
      rightArmPivot.rotation.x = invB * normRightArmX + b * danceRightArmX;
      rightForearmPivot.rotation.z = invB * normRightForeZ + b * danceRightForeZ;
      rightForearmPivot.rotation.x = b * danceRightForeX;

      // 8) Head: Poised, upright & naturally counter-stabilized!
      const targetHeadY = THREE.MathUtils.clamp(mouseNormX * 0.25, -0.28, 0.28);
      const targetHeadX = THREE.MathUtils.clamp(-mouseNormY * 0.12, -0.15, 0.15);
      const desiredHeadY = targetHeadY - topSp.twistY * 0.75 + b * Math.sin(beat * 0.5) * 0.08;
      const desiredHeadX = targetHeadX - topSp.pitchX * 0.85;
      headPivot.rotation.y += (desiredHeadY - headPivot.rotation.y) * Math.min(1, dt * 8);
      headPivot.rotation.x += (desiredHeadX - headPivot.rotation.x) * Math.min(1, dt * 8);
      headPivot.rotation.z =
        invB * Math.sin(t * 2.2) * 0.06 +
        b * (-topSp.tiltZ * 0.75 + Math.sin(beat) * 0.06);

      sparksGroup.position.y = 0.82 + Math.sin(t * (5.2 + b * 4.0)) * (0.045 + b * 0.03);
      sparksGroup.rotation.z = Math.sin(t * (4.0 + b * 3.8)) * (0.08 + b * 0.12);

      // 9) Confetti ring (stays cleanly around Rita, never blocking her face!)
      if (confettiGroup.visible) {
        for (let i = 0; i < confettiPieces.length; i++) {
          const c = confettiPieces[i];
          const a = c.angle + t * c.speed;
          const r = c.radius + Math.sin(t * 1.5 + c.phase) * 0.14;
          const y = 3.05 - ((t * c.fallSpeed + c.phase) % 2.85);
          c.mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
          c.mesh.rotation.x = t * c.rotSpeedX + c.phase;
          c.mesh.rotation.y = t * c.rotSpeedY;
          c.mesh.scale.setScalar(b);
        }
      }

      // 10) Expressive Blinking & Happy Eyes
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkProgress = 1;
        blinkTimer = 2.4 + Math.random() * 2.4;
      }
      if (blinkProgress > 0) {
        blinkProgress = Math.max(0, blinkProgress - dt * 7.5);
        const eyeScaleY = 1 - Math.sin(blinkProgress * Math.PI) * 0.88;
        leftEye.scale.y = eyeScaleY;
        rightEye.scale.y = eyeScaleY;
      } else {
        const happyPulse = b * (0.95 + Math.sin(beat * 2) * 0.06);
        leftEye.scale.y = invB + happyPulse;
        rightEye.scale.y = invB + happyPulse;
      }

      renderer.render(scene, camera);
    }

    animate();
  }

  window.addEventListener("DOMContentLoaded", initRitaMascot3D);
})();
