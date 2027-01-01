/**
 * RITA 3D Mascot Stage (`mascot-3d.js`)
 * Faithful Neobrutalist 3D character of Rita (speech-bubble helmet, dark visor,
 * expressive capsule eyes, twin spark antennae, waving right arm, joyful bounce).
 */
(function () {
  "use strict";

  function initRitaMascot3D() {
    const container = document.getElementById("rita-mascot-canvas-box");
    const speechEl = document.getElementById("mascot-speech-bubble");
    if (!container || typeof window.THREE === "undefined") return;

    const THREE = window.THREE;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xffffff);

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 420;
    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0.1, 1.85, 8.2);
    camera.lookAt(0, 1.25, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputEncoding = THREE.sRGBEncoding;
    container.appendChild(renderer.domElement);

    // Bright crisp directional + ambient lighting (flat comic cel-look)
    const ambient = new THREE.AmbientLight(0xffffff, 0.86);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.45);
    keyLight.position.set(4, 7, 6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffc900, 0.2);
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
    const baseGeo = new THREE.BoxGeometry(3.1, 0.34, 2.5);
    const baseMesh = new THREE.Mesh(baseGeo, matYellow);
    baseMesh.position.y = -0.17;
    pedestalGroup.add(baseMesh);
    addEdges(baseMesh, baseGeo, 0x000000);

    // Hard offset black plinth shadow (no blur!)
    const baseShadowGeo = new THREE.BoxGeometry(3.1, 0.34, 2.5);
    const baseShadow = new THREE.Mesh(baseShadowGeo, matInk);
    baseShadow.position.set(0.16, -0.25, -0.14);
    pedestalGroup.add(baseShadow);

    // Accent corner tile on pedestal
    const tileGeo = new THREE.BoxGeometry(0.52, 0.06, 0.52);
    const tilePink = new THREE.Mesh(tileGeo, matPink);
    tilePink.position.set(-1.12, 0.03, 0.85);
    addEdges(tilePink, tileGeo, 0x000000);
    pedestalGroup.add(tilePink);

    const tilePeri = new THREE.Mesh(tileGeo, matPeriwinkle);
    tilePeri.position.set(1.12, 0.03, -0.82);
    addEdges(tilePeri, tileGeo, 0x000000);
    pedestalGroup.add(tilePeri);

    stageGroup.add(pedestalGroup);

    // Flat dynamic contact shadow right under Rita's feet
    const contactShadowGeo = new THREE.CircleGeometry(0.76, 28);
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
    // RITA CHARACTER RIG
    // =========================================================
    const ritaRoot = new THREE.Group();
    stageGroup.add(ritaRoot);

    // Legs (stubby cute articulated legs with black-outlined shoes)
    function createLeg(xPos) {
      const legPivot = new THREE.Group();
      legPivot.position.set(xPos, 0.48, 0);

      const thighGeo = new THREE.CylinderGeometry(0.13, 0.14, 0.36, 16);
      const thigh = makeOutlinedMesh(thighGeo, matWhite, 1.12);
      thigh.position.y = -0.18;
      legPivot.add(thigh);

      const shoeGeo = new THREE.BoxGeometry(0.32, 0.18, 0.46);
      const shoe = makeOutlinedMesh(shoeGeo, matPeriwinkle, 1.1);
      shoe.position.set(0, -0.39, 0.08);
      addEdges(shoe.children[0], shoeGeo, 0x000000);
      legPivot.add(shoe);

      return legPivot;
    }

    const leftLeg = createLeg(-0.3);
    const rightLeg = createLeg(0.3);
    ritaRoot.add(leftLeg);
    ritaRoot.add(rightLeg);

    // Torso (rounded teal & white robot body)
    const bodyGroup = new THREE.Group();
    bodyGroup.position.set(0, 0.88, 0);
    ritaRoot.add(bodyGroup);

    const torsoGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.78, 24);
    const torso = makeOutlinedMesh(torsoGeo, matTeal, 1.07);
    bodyGroup.add(torso);

    // Chest badge (yellow neobrutalist core plate)
    const badgeGeo = new THREE.BoxGeometry(0.52, 0.28, 0.14);
    const badge = new THREE.Mesh(badgeGeo, matYellow);
    badge.position.set(0, 0.04, 0.44);
    addEdges(badge, badgeGeo, 0x000000);
    bodyGroup.add(badge);

    // Tiny status dots on chest badge
    const dotGeo = new THREE.BoxGeometry(0.08, 0.08, 0.05);
    [-0.14, 0, 0.14].forEach((dx, idx) => {
      const mat = idx === 0 ? matPink : idx === 1 ? matInk : matWhite;
      const dot = new THREE.Mesh(dotGeo, mat);
      dot.position.set(dx, 0.04, 0.51);
      bodyGroup.add(dot);
    });

    // Left Arm (friendly balancing arm)
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.56, 0.24, 0);
    bodyGroup.add(leftArmPivot);

    const armGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.52, 14);
    const leftArmMesh = makeOutlinedMesh(armGeo, matWhite, 1.13);
    leftArmMesh.position.y = -0.22;
    leftArmPivot.add(leftArmMesh);

    const handGeo = new THREE.SphereGeometry(0.16, 16, 16);
    const leftHand = makeOutlinedMesh(handGeo, matYellow, 1.13);
    leftHand.position.y = -0.5;
    leftArmPivot.add(leftHand);
    leftArmPivot.rotation.z = 0.42;

    // Right Arm (RAISED HIGH & WAVING warmly at the viewer!)
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.58, 0.28, 0.16);
    bodyGroup.add(rightArmPivot);

    const rightUpperMesh = makeOutlinedMesh(armGeo, matWhite, 1.13);
    rightUpperMesh.position.y = 0.28;
    rightArmPivot.add(rightUpperMesh);

    const rightForearmPivot = new THREE.Group();
    rightForearmPivot.position.set(0, 0.56, 0);
    rightArmPivot.add(rightForearmPivot);

    const palmGeo = new THREE.BoxGeometry(0.32, 0.32, 0.16);
    const rightHand = makeOutlinedMesh(palmGeo, matYellow, 1.12);
    rightHand.position.y = 0.14;
    addEdges(rightHand.children[0], palmGeo, 0x000000);
    rightForearmPivot.add(rightHand);

    // Cute fingers sticking up for an unmistakable friendly wave!
    const fingerGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.2, 10);
    [-0.09, 0, 0.09].forEach((fx) => {
      const f = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
      f.position.set(fx, 0.35, 0);
      rightForearmPivot.add(f);
    });
    const thumb = makeOutlinedMesh(fingerGeo, matYellow, 1.2);
    thumb.position.set(-0.18, 0.16, 0);
    thumb.rotation.z = 0.72;
    rightForearmPivot.add(thumb);

    // =========================================================
    // RITA SIGNATURE SPEECH-BUBBLE HEAD (from rita-logo.svg!)
    // =========================================================
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.02, 0);
    headPivot.scale.set(0.84, 0.84, 0.84);
    bodyGroup.add(headPivot);

    // Build rounded speech-bubble silhouette with bottom-left tail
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

    // Recessed Jet-Black Visor Face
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

    // Two Expressive White Capsule Eyes (matching rita-logo.svg)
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

    // Twin Signature Spark Antennae (top-right of head!)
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
    // INTERACTION STATE (Drag rotate + Wave / Jump / Spin)
    // =========================================================
    let targetRotY = -0.18;
    let currentRotY = -0.18;
    let mouseNormX = 0;
    let mouseNormY = 0;
    let isDragging = false;
    let dragStartX = 0;
    let dragStartRot = 0;

    let waveBoost = 0;
    let jumpBoost = 0;
    let spinRemaining = 0;

    const greetings = [
      "أهلاً يا دكتور! أنا ريتا — جاهزة أعرضلك نظام الـ 7 وكلاء ونظرية الألعاب!",
      "مرحباً! كل رقم بطلّعه موثّق بـ [[slot_id]] — صفر هلوسة!",
      "جرّب المحاكي الـ 3D تحت وشوف Stackelberg وMinimax لايف!",
      "سعيدة جداً بوجودكم في مناقشة كلية الحاسبات والذكاء الاصطناعي — جامعة سفنكس!",
    ];
    let greetingIdx = 0;

    function sayNextGreeting(customText) {
      if (!speechEl) return;
      if (customText) {
        speechEl.textContent = customText;
        return;
      }
      greetingIdx = (greetingIdx + 1) % greetings.length;
      speechEl.textContent = greetings[greetingIdx];
    }

    function triggerWave() {
      waveBoost = 1.0;
      sayNextGreeting("أهلاً وسهلاً يا دكتور! يسعدني أقدّملك مشروع ريتا النهاردة!");
    }

    function triggerJump() {
      jumpBoost = 1.0;
      sayNextGreeting("نطّة ترحيب! 7 وكلاء متعاونين + بحوث عمليات + نظرية ألعاب!");
    }

    function triggerSpin() {
      spinRemaining = Math.PI * 2;
      sayNextGreeting("لفّة 360° كاملة! اسحبني بالماوس في أي وقت عشان تشوفني من كل زاوية.");
    }

    // Wire UI buttons
    const btnWave = document.getElementById("btn-mascot-wave");
    const btnJump = document.getElementById("btn-mascot-jump");
    const btnSpin = document.getElementById("btn-mascot-spin");
    if (btnWave) btnWave.addEventListener("click", triggerWave);
    if (btnJump) btnJump.addEventListener("click", triggerJump);
    if (btnSpin) btnSpin.addEventListener("click", triggerSpin);

    // Drag to rotate + click to wave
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
        waveBoost = 1.0;
        jumpBoost = 0.7;
        sayNextGreeting();
      }
      isDragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch (_) {}
    });

    renderer.domElement.addEventListener("pointerleave", () => {
      isDragging = false;
    });

    // Resize observer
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

    // =========================================================
    // ANIMATION LOOP (Bouncing + Waving + Blinking)
    // =========================================================
    const clock = new THREE.Clock();
    let blinkTimer = 2.4;
    let blinkProgress = 0;

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.getElapsedTime();

      if (reducedMotion) {
        // Welcoming static pose for reduced-motion preference
        rightArmPivot.rotation.z = -0.35;
        rightForearmPivot.rotation.z = 0.25;
        stageGroup.rotation.y = currentRotY;
        renderer.render(scene, camera);
        return;
      }

      // Smooth spin impulse
      if (spinRemaining > 0.01) {
        const step = Math.min(spinRemaining, dt * 7.2);
        targetRotY += step;
        spinRemaining -= step;
      }
      currentRotY += (targetRotY - currentRotY) * Math.min(1, dt * 8);
      stageGroup.rotation.y = currentRotY;

      // Decay boosts
      waveBoost = Math.max(0, waveBoost - dt * 0.55);
      jumpBoost = Math.max(0, jumpBoost - dt * 1.15);

      // Joyful continuous bounce ("بيتنطط كده") + extra jump burst
      const hopWave = Math.abs(Math.sin(t * 3.4));
      const extraHop = Math.sin(jumpBoost * Math.PI) * 0.58;
      const bounceY = hopWave * 0.34 + extraHop;
      ritaRoot.position.y = bounceY;

      // Subtle cartoon squash & stretch
      const squash = 1 - Math.max(0, 0.14 - hopWave) * 0.55;
      const stretch = 1 + bounceY * 0.08;
      ritaRoot.scale.set(2 - stretch, squash * stretch, 2 - stretch);

      // Ground contact shadow responds to height
      const shadowScale = Math.max(0.58, 1 - bounceY * 0.45);
      contactShadow.scale.set(shadowScale, shadowScale, 1);
      contactShadowMat.opacity = 0.26 * shadowScale;

      // Legs kick lightly while hopping
      leftLeg.rotation.x = Math.sin(t * 3.4) * 0.18;
      rightLeg.rotation.x = -Math.sin(t * 3.4) * 0.18;

      // Left arm gentle sway
      leftArmPivot.rotation.z = 0.42 + Math.sin(t * 3.4 + 0.6) * 0.14;

      // Right arm enthusiastic waving ("بيشاور لك") angled clearly outward beside head
      const waveSpeed = 7.2 + waveBoost * 5.0;
      const waveAmp = 0.3 + waveBoost * 0.18;
      rightArmPivot.rotation.z = -0.68 + Math.sin(t * waveSpeed) * (waveAmp * 0.48);
      rightArmPivot.rotation.x = 0.22;
      rightForearmPivot.rotation.z = 0.32 + Math.sin(t * waveSpeed - 0.5) * waveAmp;

      // Head tracks cursor gently + playful tilt
      const targetHeadY = THREE.MathUtils.clamp(mouseNormX * 0.28, -0.32, 0.32);
      const targetHeadX = THREE.MathUtils.clamp(-mouseNormY * 0.16, -0.2, 0.2);
      headPivot.rotation.y += (targetHeadY - headPivot.rotation.y) * Math.min(1, dt * 6);
      headPivot.rotation.x += (targetHeadX - headPivot.rotation.x) * Math.min(1, dt * 6);
      headPivot.rotation.z = Math.sin(t * 2.2) * 0.06;

      // Spark antennae float & pulse
      sparksGroup.position.y = 0.82 + Math.sin(t * 5.2) * 0.05;
      sparksGroup.rotation.z = Math.sin(t * 4.0) * 0.09;

      // Natural blinking eyes
      blinkTimer -= dt;
      if (blinkTimer <= 0) {
        blinkProgress = 1;
        blinkTimer = 2.6 + Math.random() * 2.5;
      }
      if (blinkProgress > 0) {
        blinkProgress = Math.max(0, blinkProgress - dt * 7.5);
        const eyeScaleY = 1 - Math.sin(blinkProgress * Math.PI) * 0.88;
        leftEye.scale.y = eyeScaleY;
        rightEye.scale.y = eyeScaleY;
      } else {
        leftEye.scale.y = 1;
        rightEye.scale.y = 1;
      }

      renderer.render(scene, camera);
    }

    animate();
  }

  window.addEventListener("DOMContentLoaded", initRitaMascot3D);
})();
