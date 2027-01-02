/**
 * RITA 3D Mascot Stage (`mascot-3d.js`)
 * Neobrutalist 3D character of Rita with:
 *   - Articulated 3-segment flexible spine (hip -> mid-waist -> upper chest)
 *   - Festive Gold & Pink Coin Hip Scarf with jingling physics-lagged coins
 *   - Dual 2-joint flowing serpentine snake arms + friendly wave mode
 *   - 4-phase smooth Egyptian Raqs Sharqi choreography (Maya Figure-8, Shimmy,
 *     Liquid Spine Undulation, Hip-Drop Accents) synced to 112 BPM Maqsum rhythm
 *   - Optional Web Audio synthesized Egyptian Darbuka/Tabla beat + 3D confetti
 */
(function () {
  "use strict";

  // =========================================================
  // LIGHTWEIGHT WEB AUDIO EGYPTIAN MAQSUM TABLA SYNTH (112 BPM)
  // Pattern (8 eighth-notes): DUM - TAK - ka - TAK - DUM - ka - TAK - ka
  // =========================================================
  function createTablaSynth(bpm) {
    let ctx = null;
    let timerId = null;
    let step = 0;
    let playing = false;

    const stepMs = (60 / bpm / 2) * 1000; // eighth note duration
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
      // Crisp rim tone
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

      // Tiny bright slap burst (filtered noise)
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
    const speechEl = document.getElementById("mascot-speech-bubble");
    if (!container || typeof window.THREE === "undefined") return;

    const THREE = window.THREE;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const BPM = 112;
    const BEAT_RAD = (BPM / 60) * Math.PI * 2; // 1 beat = 2*pi rad
    const tabla = createTablaSynth(BPM);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0.08, 1.92, 8.45);
    camera.lookAt(0, 1.25, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    // Bright crisp directional + ambient lighting (flat comic cel-look)
    const ambient = new THREE.AmbientLight(0xffffff, 0.88);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.45);
    keyLight.position.set(4, 7, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffc900, 0.24);
    rimLight.position.set(-5, 3, -4);
    scene.add(rimLight);

    // Materials (flat neobrutalist palette + crisp black ink outlines)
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

    // Root stage group (for user drag rotation)
    const stageGroup = new THREE.Group();
    scene.add(stageGroup);

    // Chunky Neobrutalist Pedestal
    const pedestalGroup = new THREE.Group();
    const baseGeo = new THREE.BoxGeometry(3.2, 0.34, 2.6);
    const baseMesh = new THREE.Mesh(baseGeo, matYellow);
    baseMesh.position.y = -0.17;
    pedestalGroup.add(baseMesh);
    addEdges(baseMesh, baseGeo, 0x000000);

    // Hard offset black plinth shadow (no blur!)
    const baseShadowGeo = new THREE.BoxGeometry(3.2, 0.34, 2.6);
    const baseShadow = new THREE.Mesh(baseShadowGeo, matInk);
    baseShadow.position.set(0.16, -0.25, -0.14);
    pedestalGroup.add(baseShadow);

    // Accent corner tiles on pedestal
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

    // Flat dynamic contact shadow right under Rita's feet
    const contactShadowGeo = new THREE.CircleGeometry(0.8, 28);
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
    // FESTIVE 3D CONFETTI & CELEBRATION SPARKLES
    // =========================================================
    const confettiGroup = new THREE.Group();
    stageGroup.add(confettiGroup);
    const confettiPieces = [];
    const confettiMats = [matYellow, matPink, matTeal, matPeriwinkle];
    const confettiGeo = new THREE.BoxGeometry(0.14, 0.14, 0.03);

    for (let i = 0; i < 34; i++) {
      const piece = new THREE.Mesh(confettiGeo, confettiMats[i % confettiMats.length]);
      addEdges(piece, confettiGeo, 0x000000);
      const angle = (i / 34) * Math.PI * 2;
      const radius = 1.25 + (i % 5) * 0.24;
      const baseY = 0.55 + (i % 7) * 0.42;
      piece.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      confettiGroup.add(piece);
      confettiPieces.push({
        mesh: piece,
        angle,
        radius,
        speed: 0.55 + (i % 4) * 0.18,
        fallSpeed: 0.42 + (i % 3) * 0.16,
        phase: i * 0.7,
        rotSpeedX: 2.2 + (i % 3),
        rotSpeedY: 1.8 + (i % 4),
      });
    }

    // =========================================================
    // RITA ARTICULATED FLEXIBLE CHARACTER RIG
    // =========================================================
    const ritaRoot = new THREE.Group();
    stageGroup.add(ritaRoot);

    // Articulated Legs (upper + knee bend for real shimmy drive!)
    function createLeg(xPos) {
      const legPivot = new THREE.Group();
      legPivot.position.set(xPos, 0.52, 0);

      const thighGeo = new THREE.CylinderGeometry(0.125, 0.13, 0.26, 16);
      const thigh = makeOutlinedMesh(thighGeo, matWhite, 1.12);
      thigh.position.y = -0.13;
      legPivot.add(thigh);

      const kneePivot = new THREE.Group();
      kneePivot.position.set(0, -0.24, 0);
      legPivot.add(kneePivot);

      const shinGeo = new THREE.CylinderGeometry(0.12, 0.13, 0.2, 16);
      const shin = makeOutlinedMesh(shinGeo, matWhite, 1.12);
      shin.position.y = -0.08;
      kneePivot.add(shin);

      const shoeGeo = new THREE.BoxGeometry(0.32, 0.17, 0.46);
      const shoe = makeOutlinedMesh(shoeGeo, matPeriwinkle, 1.1);
      shoe.position.set(0, -0.2, 0.08);
      addEdges(shoe.children[0], shoeGeo, 0x000000);
      kneePivot.add(shoe);

      return { legPivot, kneePivot };
    }

    const leftLegObj = createLeg(-0.3);
    const rightLegObj = createLeg(0.3);
    ritaRoot.add(leftLegObj.legPivot);
    ritaRoot.add(rightLegObj.legPivot);

    // --- SEGMENT 1: FLEXIBLE HIPS / PELVIS + COIN SCARF ---
    const hipGroup = new THREE.Group();
    hipGroup.position.set(0, 0.62, 0);
    ritaRoot.add(hipGroup);

    const pelvisGeo = new THREE.CylinderGeometry(0.46, 0.53, 0.3, 24);
    const pelvisMesh = makeOutlinedMesh(pelvisGeo, matTeal, 1.075);
    hipGroup.add(pelvisMesh);

    // Festive Belly-Dance Coin Hip Scarf (Pink sash + 14 swinging gold coins!)
    const hipScarfGroup = new THREE.Group();
    hipScarfGroup.position.set(0, -0.02, 0);
    hipGroup.add(hipScarfGroup);

    const sashGeo = new THREE.TorusGeometry(0.515, 0.075, 12, 28);
    const sashMesh = makeOutlinedMesh(sashGeo, matPink, 1.06);
    sashMesh.rotation.x = Math.PI / 2;
    hipScarfGroup.add(sashMesh);

    const coinPivots = [];
    const coinGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.028, 12);
    const numCoins = 14;
    for (let i = 0; i < numCoins; i++) {
      const a = (i / numCoins) * Math.PI * 2;
      const pivot = new THREE.Group();
      pivot.position.set(Math.cos(a) * 0.55, -0.05, Math.sin(a) * 0.55);
      pivot.rotation.y = -a + Math.PI / 2;

      const coin = makeOutlinedMesh(coinGeo, matYellow, 1.15);
      coin.rotation.x = Math.PI / 2;
      coin.position.y = -0.11;
      pivot.add(coin);

      hipScarfGroup.add(pivot);
      coinPivots.push({ pivot, angle: a });
    }

    // --- SEGMENT 2: FLEXIBLE MID-WAIST CORE (Allows liquid camel waves!) ---
    const midWaistGroup = new THREE.Group();
    midWaistGroup.position.set(0, 0.22, 0);
    hipGroup.add(midWaistGroup);

    const waistGeo = new THREE.CylinderGeometry(0.42, 0.45, 0.26, 24);
    const waistMesh = makeOutlinedMesh(waistGeo, matTeal, 1.075);
    waistMesh.position.y = 0.08;
    midWaistGroup.add(waistMesh);

    // Decorative yellow belly accent ring
    const waistRingGeo = new THREE.TorusGeometry(0.435, 0.032, 10, 24);
    const waistRing = new THREE.Mesh(waistRingGeo, matYellow);
    waistRing.rotation.x = Math.PI / 2;
    waistRing.position.y = 0.06;
    midWaistGroup.add(waistRing);

    // --- SEGMENT 3: UPPER CHEST + BADGE + SHOULDERS ---
    const chestGroup = new THREE.Group();
    chestGroup.position.set(0, 0.24, 0);
    midWaistGroup.add(chestGroup);

    const chestGeo = new THREE.CylinderGeometry(0.46, 0.43, 0.34, 24);
    const chestMesh = makeOutlinedMesh(chestGeo, matTeal, 1.075);
    chestMesh.position.y = 0.14;
    chestGroup.add(chestMesh);

    // Chest badge (yellow neobrutalist core plate)
    const badgeGeo = new THREE.BoxGeometry(0.5, 0.25, 0.14);
    const badge = new THREE.Mesh(badgeGeo, matYellow);
    badge.position.set(0, 0.15, 0.42);
    addEdges(badge, badgeGeo, 0x000000);
    chestGroup.add(badge);

    // Tiny status dots on chest badge
    const dotGeo = new THREE.BoxGeometry(0.075, 0.075, 0.05);
    [-0.13, 0, 0.13].forEach((dx, idx) => {
      const mat = idx === 0 ? matPink : idx === 1 ? matInk : matWhite;
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.position.set(dx, 0.15, 0.49);
      chestGroup.add(dot);
    });

    // --- LEFT ARM (2-Joint Articulated for Fluid Snake Arms!) ---
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.54, 0.22, 0.04);
    chestGroup.add(leftArmPivot);

    const upperArmGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.4, 14);
    const leftUpperMesh = makeOutlinedMesh(upperArmGeo, matWhite, 1.13);
    leftUpperMesh.position.y = -0.18;
    leftArmPivot.add(leftUpperMesh);

    const leftForearmPivot = new THREE.Group();
    leftForearmPivot.position.set(0, -0.38, 0);
    leftArmPivot.add(leftForearmPivot);

    const forearmGeo = new THREE.CylinderGeometry(0.092, 0.095, 0.34, 14);
    const leftForearmMesh = makeOutlinedMesh(forearmGeo, matWhite, 1.13);
    leftForearmMesh.position.y = -0.15;
    leftForearmPivot.add(leftForearmMesh);

    const handBallGeo = new THREE.SphereGeometry(0.145, 16, 16);
    const leftHand = makeOutlinedMesh(handBallGeo, matYellow, 1.13);
    leftHand.position.y = -0.35;
    leftForearmPivot.add(leftHand);

    // Pink festive wrist bangle on left wrist!
    const bangleGeo = new THREE.TorusGeometry(0.115, 0.028, 10, 18);
    const leftBangle = new THREE.Mesh(bangleGeo, matPink);
    leftBangle.rotation.x = Math.PI / 2;
    leftBangle.position.y = -0.26;
    leftForearmPivot.add(leftBangle);

    // --- RIGHT ARM (2-Joint Articulated: Graceful Snake Arm + Friendly Wave!) ---
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.54, 0.22, 0.1);
    chestGroup.add(rightArmPivot);

    const rightUpperMesh = makeOutlinedMesh(upperArmGeo, matWhite, 1.13);
    rightUpperMesh.position.y = 0.2;
    rightArmPivot.add(rightUpperMesh);

    const rightForearmPivot = new THREE.Group();
    rightForearmPivot.position.set(0, 0.4, 0);
    rightArmPivot.add(rightForearmPivot);

    const rightForearmMesh = makeOutlinedMesh(forearmGeo, matWhite, 1.13);
    rightForearmMesh.position.y = 0.15;
    rightForearmPivot.add(rightForearmMesh);

    const rightBangle = new THREE.Mesh(bangleGeo, matPink);
    rightBangle.rotation.x = Math.PI / 2;
    rightBangle.position.y = 0.26;
    rightForearmPivot.add(rightBangle);

    const palmGeo = new THREE.BoxGeometry(0.28, 0.28, 0.14);
    const rightHand = makeOutlinedMesh(palmGeo, matYellow, 1.12);
    rightHand.position.y = 0.36;
    addEdges(rightHand.children[0], palmGeo, 0x000000);
    rightForearmPivot.add(rightHand);

    const fingerGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.18, 10);
    [-0.08, 0, 0.08].forEach((fx) => {
      const f = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
      f.position.set(fx, 0.54, 0);
      rightForearmPivot.add(f);
    });
    const thumb = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
    thumb.position.set(-0.16, 0.38, 0);
    thumb.rotation.z = 0.72;
    rightForearmPivot.add(thumb);

    // =========================================================
    // RITA SIGNATURE SPEECH-BUBBLE HEAD (Stabilized during belly dance!)
    // =========================================================
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.94, 0);
    headPivot.scale.set(0.84, 0.84, 0.84);
    chestGroup.add(headPivot);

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
    let targetRotY = -0.12;
    let currentRotY = -0.12;
    let mouseNormX = 0;
    let mouseNormY = 0;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartRot = 0;

    let bellyDanceActive = true; // Celebratory mode ON by default after passing defense!
    let danceBlend = 1.0; // Smooth transition 0..1 between normal & belly dance
    let waveBoost = 0;
    let jumpBoost = 0;
    let spinRemaining = 0;

    const celebrationQuotes = [
      "الحمد لله المناقشة تمت على خير! وقت الاحتفال والرقص الشرقي يا أبطال! 💃🎉",
      "كنا ند بند مع الدكتور — 7 وكلاء + Stackelberg + 0% هلوسة = امتياز! 🥁✨",
      "شوف المرونة! وسط مايا Figure-8 + رعشة شيمي + موجة جسم بـ Minimax! 😂💃",
      "اضغط على زر «إيقاع الطبلة» عشان أرقصلك على المقسوم المصري بالمللي! 🥁🔥",
      "ألف مبروك يا فريق ريتا! تعبكم طلع تحفة حقيقية شرّفت جامعة سفنكس! 🏆🎉",
    ];
    const normalQuotes = [
      "أهلاً يا دكتور! أنا ريتا — جاهزة أعرضلك نظام الـ 7 وكلاء ونظرية الألعاب!",
      "مرحباً! كل رقم بطلّعه موثّق بـ [[slot_id]] — صفر هلوسة!",
      "جرّب المحاكي الـ 3D تحت وشوف Stackelberg وMinimax لايف!",
    ];
    let quoteIdx = 0;

    function sayQuote(customText) {
      if (!speechEl) return;
      if (customText) {
        speechEl.textContent = customText;
        return;
      }
      const list = bellyDanceActive ? celebrationQuotes : normalQuotes;
      quoteIdx = (quoteIdx + 1) % list.length;
      speechEl.textContent = list[quoteIdx];
    }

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
      hipScarfGroup.visible = bellyDanceActive || danceBlend > 0.05;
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
        sayQuote(
          bellyDanceActive
            ? "يلا نحتفل! رقص شرقي بمرونة كاملة على نجاح المناقشة! 💃🎉"
            : "رجعت لوضع الترحيب الرسمي! اضغط «رقص شرقي» تاني في أي وقت."
        );
      });
    }

    if (btnTabla) {
      btnTabla.addEventListener("click", () => {
        if (tabla.isPlaying()) {
          tabla.stop();
          sayQuote("هدّينا الطبلة شوية — بس المرونة لسه شغالة! 💃");
        } else {
          if (!bellyDanceActive) {
            bellyDanceActive = true;
            syncDanceUI();
          }
          tabla.start();
          sayQuote("دُم تك تك دُم تك! 🥁💃 شوف الوسط ماشي على الإيقاع المصري إزاي!");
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
        sayQuote("أهلاً وسهلاً يا دكتور! يسعدني أقدّملك مشروع ريتا!");
      });
    }

    if (btnJump) {
      btnJump.addEventListener("click", () => {
        jumpBoost = 1.0;
        sayQuote(
          bellyDanceActive
            ? "نطّة فرحة بالنجاح! 🥳💃"
            : "نطّة ترحيب! 7 وكلاء متعاونين + بحوث عمليات + نظرية ألعاب!"
        );
      });
    }

    if (btnSpin) {
      btnSpin.addEventListener("click", () => {
        spinRemaining = Math.PI * 2;
        sayQuote(
          bellyDanceActive
            ? "لفّة احتفالية 360° بمرونة كاملة! 💃✨"
            : "لفّة 360° كاملة! اسحبني بالماوس في أي وقت."
        );
      });
    }

    syncDanceUI();
    syncTablaUI();

    // Drag to rotate + click to trigger festive spin/quote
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
          jumpBoost = 0.5;
        } else {
          waveBoost = 1.0;
          jumpBoost = 0.7;
        }
        sayQuote();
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

    // Helper: smooth crossfade weight for cyclic dance phases
    function smoothBump(phasePos, center, halfWidth) {
      let d = Math.abs(phasePos - center);
      if (d > 2) d = 4 - d;
      const x = Math.max(0, 1 - d / halfWidth);
      return x * x * (3 - 2 * x);
    }

    // =========================================================
    // ANIMATION LOOP (Silky 4-Phase Belly Dance + Classic Wave)
    // =========================================================
    const clock = new THREE.Clock();
    let blinkTimer = 2.4;
    let blinkProgress = 0;

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      if (reducedMotion) {
        rightArmPivot.rotation.z = -0.35;
        rightForearmPivot.rotation.z = 0.25;
        stageGroup.rotation.y = currentRotY;
        renderer.render(scene, camera);
        return;
      }

      // Smoothly blend between normal (0) and belly-dance celebration (1)
      const targetBlend = bellyDanceActive ? 1.0 : 0.0;
      danceBlend += (targetBlend - danceBlend) * Math.min(1, dt * 4.5);
      const b = danceBlend;
      const invB = 1 - b;

      hipScarfGroup.visible = b > 0.04;
      confettiGroup.visible = b > 0.04;
      leftBangle.visible = b > 0.04;
      rightBangle.visible = b > 0.04;

      // Spin impulse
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
      // CHOREOGRAPHY MATH (Synced to 112 BPM Maqsum Rhythm)
      // =====================================================
      const beat = t * (BEAT_RAD / 2); // half-beat phase for sensual fluid sway
      const cycle = (t / 3.8) % 4; // 4 smooth repeating dance phrases (~15s loop)

      // Smooth phase weights (always sum nicely with gentle overlap)
      const wMaya = smoothBump(cycle, 0.5, 0.95); // Horizontal Figure-8 (Maya / ∞)
      const wShimmy = smoothBump(cycle, 1.5, 0.85); // Fast Egyptian Hip Shimmy
      const wCamel = smoothBump(cycle, 2.5, 0.95); // Liquid Spine Camel Undulation
      const wAccent = smoothBump(cycle, 3.5, 0.9); // Crisp Rhythmic Hip Drops

      // 1) Root vertical groove (grounded knees in belly dance vs bouncy hop in wave mode)
      const normalHop = Math.abs(Math.sin(t * 3.4)) * 0.32;
      const danceGroove =
        Math.sin(beat * 2) * 0.045 +
        wAccent * Math.max(0, Math.sin(beat * 2)) * 0.06;
      const extraHop = Math.sin(jumpBoost * Math.PI) * 0.54;
      const rootY = invB * normalHop + b * danceGroove + extraHop;
      ritaRoot.position.y = rootY;

      // Subtle squash & stretch in normal mode, supple breathing in dance mode
      const squash = 1 - invB * Math.max(0, 0.14 - Math.abs(Math.sin(t * 3.4))) * 0.5;
      const stretch = 1 + rootY * 0.06;
      ritaRoot.scale.set(2 - stretch, squash * stretch, 2 - stretch);

      // Contact shadow
      const shadowScale = Math.max(0.62, 1 - Math.max(0, rootY) * 0.42);
      contactShadow.scale.set(shadowScale, shadowScale, 1);
      contactShadowMat.opacity = 0.25 * shadowScale;

      // 2) HIPS / PELVIS (Maya ∞ figure-8 + Shimmy + Camel wave + Hip Drops!)
      const shimmyOsc = Math.sin(t * 27.0); // Fast silky Egyptian shimmy!
      const hipSlideX =
        wMaya * Math.sin(beat) * 0.26 +
        wShimmy * Math.sin(beat * 0.7) * 0.12 +
        wCamel * Math.sin(beat * 0.8) * 0.1 +
        wAccent * Math.sin(beat) * 0.22;

      const hipSlideZ =
        wMaya * Math.sin(beat * 2) * 0.13 + // True Lissajous ∞ figure-8!
        wCamel * Math.sin(beat * 1.4 - 1.9) * 0.18;

      const hipTiltZ =
        wMaya * Math.cos(beat) * 0.24 +
        wShimmy * shimmyOsc * 0.11 +
        wAccent * Math.sin(beat * 2) * 0.28;

      const hipTwistY =
        wMaya * Math.sin(beat) * 0.34 +
        wShimmy * shimmyOsc * 0.26 +
        wAccent * Math.cos(beat) * 0.28;

      const hipPitchX = wCamel * Math.sin(beat * 1.4 - 1.8) * 0.24;

      hipGroup.position.x = b * hipSlideX;
      hipGroup.position.z = b * hipSlideZ;
      hipGroup.rotation.z = b * hipTiltZ;
      hipGroup.rotation.y = b * hipTwistY;
      hipGroup.rotation.x = b * hipPitchX;

      // 3) MID-WAIST CORE (Travelling liquid body wave & counter-isolation!)
      const waistSlideX =
        -hipSlideX * 0.42 + wCamel * Math.sin(beat * 1.4 - 0.9) * 0.08;
      const waistSlideZ = wCamel * Math.sin(beat * 1.4 - 0.9) * 0.15;
      const waistTiltZ = -hipTiltZ * 0.55 + Math.sin(beat - 0.8) * 0.14;
      const waistPitchX = wCamel * Math.sin(beat * 1.4 - 0.9) * 0.26;
      const waistTwistY = -hipTwistY * 0.55 + Math.sin(beat * 0.9) * 0.18;

      midWaistGroup.position.x = b * waistSlideX;
      midWaistGroup.position.z = b * waistSlideZ;
      midWaistGroup.rotation.z = b * waistTiltZ;
      midWaistGroup.rotation.x = b * waistPitchX;
      midWaistGroup.rotation.y = b * waistTwistY;

      // 4) UPPER CHEST / RIBCAGE (Fluid counter-glide & graceful chest pops!)
      const chestSlideX = -hipSlideX * 0.38 + Math.sin(beat * 0.7) * 0.09;
      const chestSlideZ = wCamel * Math.sin(beat * 1.4) * 0.12;
      const chestTiltZ = -hipTiltZ * 0.35 - waistTiltZ * 0.35 + Math.sin(beat * 0.8) * 0.08;
      const chestPitchX = wCamel * Math.sin(beat * 1.4) * 0.2 + wAccent * Math.sin(beat * 2) * 0.08;
      const chestTwistY = -hipTwistY * 0.38 + Math.sin(beat * 0.65) * 0.22;

      chestGroup.position.x = b * chestSlideX;
      chestGroup.position.z = b * chestSlideZ;
      chestGroup.rotation.z = b * chestTiltZ;
      chestGroup.rotation.x = b * chestPitchX;
      chestGroup.rotation.y = b * chestTwistY;

      // 5) GOLD COINS ON HIP SCARF (Jingle & flare outward with hip velocity!)
      if (hipScarfGroup.visible) {
        const energy = 0.22 + wShimmy * 0.55 + wAccent * 0.4 + Math.abs(hipTiltZ) * 1.1;
        for (let i = 0; i < coinPivots.length; i++) {
          const cp = coinPivots[i];
          const flare =
            0.18 +
            energy * 0.45 +
            Math.sin(t * 24 + cp.angle * 3) * (0.14 + wShimmy * 0.36);
          cp.pivot.rotation.x = flare;
        }
      }

      // 6) LEGS & KNEES (Alternating knee-pumping shimmy drive!)
      const danceLeftLegX =
        Math.sin(beat) * 0.14 + wShimmy * shimmyOsc * 0.16;
      const danceRightLegX =
        -Math.sin(beat) * 0.14 - wShimmy * shimmyOsc * 0.16;
      const normalLeftLegX = Math.sin(t * 3.4) * 0.18;
      const normalRightLegX = -Math.sin(t * 3.4) * 0.18;

      leftLegObj.legPivot.rotation.x = invB * normalLeftLegX + b * danceLeftLegX;
      rightLegObj.legPivot.rotation.x = invB * normalRightLegX + b * danceRightLegX;
      leftLegObj.kneePivot.rotation.x = b * Math.max(0, -danceLeftLegX * 1.4);
      rightLegObj.kneePivot.rotation.x = b * Math.max(0, -danceRightLegX * 1.4);

      // 7) FLOWING SERPENTINE SNAKE ARMS (2-Joint Phase-Delayed Liquid Waves!)
      // Left arm (normal: relaxed side sway; dance: overhead/sideways liquid snake wave)
      const normLeftArmZ = 0.42 + Math.sin(t * 3.4 + 0.6) * 0.14;
      const normLeftForeZ = 0.08;

      // Overhead framing during Shimmy & Camel, sinuous side-wave during Maya & Accent
      const overheadLift = wShimmy * 0.85 + wCamel * 0.45;
      const danceLeftArmZ =
        -1.55 - overheadLift * 0.72 + Math.sin(beat * 1.15) * 0.42;
      const danceLeftArmX = 0.25 + Math.cos(beat * 1.15) * 0.24;
      const danceLeftForeZ =
        -0.55 - overheadLift * 0.45 + Math.sin(beat * 1.15 - 1.15) * 0.62;
      const danceLeftForeX = Math.sin(beat * 1.15 - 0.8) * 0.25;

      leftArmPivot.rotation.z = invB * normLeftArmZ + b * danceLeftArmZ;
      leftArmPivot.rotation.x = b * danceLeftArmX;
      leftForearmPivot.rotation.z = invB * normLeftForeZ + b * danceLeftForeZ;
      leftForearmPivot.rotation.x = b * danceLeftForeX;

      // Right arm (normal: cheerful waving; dance: flowing complementary snake arm)
      const waveSpeed = 7.2 + waveBoost * 5.0;
      const waveAmp = 0.3 + waveBoost * 0.18;
      const normRightArmZ = -0.68 + Math.sin(t * waveSpeed) * (waveAmp * 0.48);
      const normRightArmX = 0.22;
      const normRightForeZ = 0.32 + Math.sin(t * waveSpeed - 0.5) * waveAmp;

      const danceRightArmZ =
        -0.88 + overheadLift * 0.42 + Math.sin(beat * 1.15 + Math.PI * 0.75) * 0.44;
      const danceRightArmX = 0.26 + Math.sin(beat * 1.15 + 0.5) * 0.24;
      const danceRightForeZ =
        0.58 + overheadLift * 0.35 + Math.sin(beat * 1.15 + Math.PI * 0.75 - 1.15) * 0.62;
      const danceRightForeX = Math.cos(beat * 1.15) * 0.22;

      rightArmPivot.rotation.z = invB * normRightArmZ + b * danceRightArmZ;
      rightArmPivot.rotation.x = invB * normRightArmX + b * danceRightArmX;
      rightForearmPivot.rotation.z = invB * normRightForeZ + b * danceRightForeZ;
      rightForearmPivot.rotation.x = b * danceRightForeX;

      // 8) HEAD (Stabilized over dancing chest + playful joyful side-tilt!)
      const targetHeadY = THREE.MathUtils.clamp(mouseNormX * 0.26, -0.3, 0.3);
      const targetHeadX = THREE.MathUtils.clamp(-mouseNormY * 0.14, -0.18, 0.18);
      const counterChestY = -b * (hipTwistY + waistTwistY + chestTwistY) * 0.68;
      const counterChestZ = -b * (hipTiltZ + waistTiltZ + chestTiltZ) * 0.65;
      const counterChestX = -b * (hipPitchX + waistPitchX + chestPitchX) * 0.7;

      const desiredHeadY = targetHeadY + counterChestY + b * Math.sin(beat * 0.5) * 0.12;
      const desiredHeadX = targetHeadX + counterChestX + b * Math.sin(beat) * 0.05;
      headPivot.rotation.y += (desiredHeadY - headPivot.rotation.y) * Math.min(1, dt * 8);
      headPivot.rotation.x += (desiredHeadX - headPivot.rotation.x) * Math.min(1, dt * 8);
      headPivot.rotation.z =
        invB * Math.sin(t * 2.2) * 0.06 +
        b * (counterChestZ + Math.sin(beat) * 0.09);

      // Spark antennae dance enthusiastically
      sparksGroup.position.y = 0.82 + Math.sin(t * (5.2 + b * 4.5)) * (0.05 + b * 0.04);
      sparksGroup.rotation.z = Math.sin(t * (4.0 + b * 4.2)) * (0.09 + b * 0.14);

      // 9) CONFETTI SWIRL & FALL
      if (confettiGroup.visible) {
        for (let i = 0; i < confettiPieces.length; i++) {
          const c = confettiPieces[i];
          const a = c.angle + t * c.speed;
          const r = c.radius + Math.sin(t * 1.6 + c.phase) * 0.15;
          const y = 3.1 - ((t * c.fallSpeed + c.phase) % 2.95);
          c.mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
          c.mesh.rotation.x = t * c.rotSpeedX + c.phase;
          c.mesh.rotation.y = t * c.rotSpeedY;
          c.mesh.scale.setScalar(b);
        }
      }

      // 10) EXPRESSIVE BLINKING & JOYFUL EYES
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
        // Slightly squint happily on rhythmic dance accents!
        const happyPulse = b * (0.94 + Math.sin(beat * 2) * 0.08);
        leftEye.scale.y = invB + happyPulse;
        rightEye.scale.y = invB + happyPulse;
      }

      renderer.render(scene, camera);
    }

    animate();
  }

  window.addEventListener("DOMContentLoaded", initRitaMascot3D);
})();
