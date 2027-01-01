/**
 * RITA Interactive 3D Isometric Multi-Agent & Game Theory Architecture (`architecture-3d.js`)
 * Orthographic 3D WebGL diagram inspired by crisp architectural isometric visuals:
 * 7 Agent 3D blocks with black ink edges, hard ground shadows, dashed 3D pipes,
 * animated packets, floating interactive labels, drag-to-orbit, and step-by-step replay.
 */
(function () {
  "use strict";

  // Spacious wide isometric layout across the full-width canvas (zero crowding!)
  const AGENT_NODES = [
    {
      id: "user",
      labelAr: "صاحب البيزنس",
      labelEn: "Query & Files",
      pos: [-8.6, 0, 3.2],
      size: [2.2, 0.36, 1.7],
      color: 0xebe4d5,
      kind: "platform",
    },
    {
      id: "supervisor",
      labelAr: "المشرف القائد (ريتا)",
      labelEn: "Supervisor · Leader",
      pos: [-3.2, 0, 1.6],
      size: [2.1, 1.55, 1.7],
      color: 0xffd84d,
      kind: "leader",
    },
    {
      id: "diagnostic",
      labelAr: "وكيل التشخيص",
      labelEn: "Diagnostic",
      pos: [-5.8, 0, -3.5],
      size: [1.75, 1.15, 1.45],
      color: 0xebe4d5,
      kind: "mutating",
    },
    {
      id: "data_analyst",
      labelAr: "محلل البيانات",
      labelEn: "Data Analyst",
      pos: [-1.1, 0, -4.4],
      size: [1.8, 1.25, 1.45],
      color: 0xb7ece4,
      kind: "follower",
    },
    {
      id: "or_strategist",
      labelAr: "استراتيجي OR",
      labelEn: "OR Strategist",
      pos: [3.4, 0, -3.8],
      size: [1.85, 1.35, 1.5],
      color: 0xcbd8ff,
      kind: "follower",
    },
    {
      id: "competitor_strategist",
      labelAr: "استراتيجي المنافسين",
      labelEn: "Stackelberg Pricing",
      pos: [4.6, 0, 1.4],
      size: [1.9, 1.4, 1.5],
      color: 0xffd4f2,
      kind: "follower",
    },
    {
      id: "research_playbook",
      labelAr: "الأبحاث والخطط",
      labelEn: "Research & Playbooks",
      pos: [0.3, 0, 4.35],
      size: [1.8, 1.15, 1.45],
      color: 0xfff0a6,
      kind: "follower",
    },
    {
      id: "critic",
      labelAr: "الناقد (Minimax Gate)",
      labelEn: "Critic Agent",
      pos: [8.4, 0, -1.3],
      size: [1.85, 1.75, 1.55],
      color: 0xebe4d5,
      kind: "critic",
    },
  ];

  // Directed pipes connecting the 7 agents (matching real execution DAG!)
  const PIPES = [
    { from: "user", to: "supervisor", stage: 1, color: 0xffc900 },
    { from: "supervisor", to: "diagnostic", stage: 2, color: 0x2563eb },
    { from: "supervisor", to: "data_analyst", stage: 2, color: 0x23a094 },
    { from: "supervisor", to: "or_strategist", stage: 3, color: 0x90a8ed },
    { from: "supervisor", to: "competitor_strategist", stage: 3, color: 0xff90e8 },
    { from: "supervisor", to: "research_playbook", stage: 3, color: 0xffc900 },
    { from: "data_analyst", to: "or_strategist", stage: 3, color: 0x23a094 },
    { from: "or_strategist", to: "critic", stage: 4, color: 0x90a8ed },
    { from: "competitor_strategist", to: "critic", stage: 4, color: 0xff90e8 },
    { from: "research_playbook", to: "critic", stage: 4, color: 0xffc900 },
    { from: "critic", to: "supervisor", stage: 5, color: 0x000000 },
  ];

  window.RitaArchitecture3D = (function () {
    let api = {
      selectAgent: function () {},
      setScenarioVisuals: function () {},
      setLiveAgents: function () {},
      clearLiveAgents: function () {},
      runStepCycle: function () {},
      resetCamera: function () {},
    };

    function init() {
      const container = document.getElementById("arch-canvas-wrap");
      const labelsLayer = document.getElementById("arch-labels-layer");
      const traceEl = document.getElementById("sim-trace-status");
      if (!container || !labelsLayer || typeof window.THREE === "undefined") return;

      const THREE = window.THREE;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0xffffff);

      const width = container.clientWidth || 1200;
      const height = container.clientHeight || 560;
      const frustumSize = 14.8;
      const aspect = width / height;

      const camera = new THREE.OrthographicCamera(
        (-frustumSize * aspect) / 2,
        (frustumSize * aspect) / 2,
        frustumSize / 2,
        -frustumSize / 2,
        0.1,
        120
      );

      // Classic crisp isometric view angle centered on spacious 7-agent layout
      const defaultAzimuth = 0.56;
      const defaultPolar = 0.96;
      let camAzimuth = defaultAzimuth;
      let camPolar = defaultPolar;
      let targetAzimuth = defaultAzimuth;
      let targetPolar = defaultPolar;
      const camRadius = 26;
      const camLookTarget = new THREE.Vector3(0.0, 0.15, 0.65);

      function updateCamera() {
        camera.position.set(
          camLookTarget.x + camRadius * Math.sin(camPolar) * Math.sin(camAzimuth),
          camLookTarget.y + camRadius * Math.cos(camPolar),
          camLookTarget.z + camRadius * Math.sin(camPolar) * Math.cos(camAzimuth)
        );
        camera.lookAt(camLookTarget);
      }
      updateCamera();

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.outputEncoding = THREE.sRGBEncoding;
      container.insertBefore(renderer.domElement, labelsLayer);

      // Flat clean lighting for crisp isometric faces
      scene.add(new THREE.AmbientLight(0xffffff, 0.85));
      const dirLight = new THREE.DirectionalLight(0xffffff, 0.42);
      dirLight.position.set(10, 18, 8);
      scene.add(dirLight);
      const fillLight = new THREE.DirectionalLight(0x90a8ed, 0.14);
      fillLight.position.set(-10, 6, -8);
      scene.add(fillLight);

      // Subtle drafting grid floor (OutOfSyntax clean warm paper look)
      const gridHelper = new THREE.GridHelper(28, 28, 0xe2dfd7, 0xf0ede6);
      gridHelper.position.set(0, -0.02, 0.2);
      scene.add(gridHelper);

      const nodeMap = {};
      const clickableMeshes = [];
      const labelElements = {};

      const matBlack = new THREE.MeshBasicMaterial({ color: 0x000000 });

      function addBlackEdges(mesh, geo) {
        const edges = new THREE.EdgesGeometry(geo);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: 0x000000 })
        );
        mesh.add(line);
      }

      // Build each 3D Agent Block
      AGENT_NODES.forEach((cfg) => {
        const group = new THREE.Group();
        group.position.set(cfg.pos[0], 0, cfg.pos[2]);

        // Hard offset flat ground shadow (Neobrutalist — never blurred!)
        const shadowGeo = new THREE.PlaneGeometry(cfg.size[0], cfg.size[2]);
        const shadowMesh = new THREE.Mesh(
          shadowGeo,
          new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 })
        );
        shadowMesh.rotation.x = -Math.PI / 2;
        shadowMesh.position.set(0.24, 0.005, 0.24);
        group.add(shadowMesh);

        // Main 3D Box
        const bodyGroup = new THREE.Group();
        const boxGeo = new THREE.BoxGeometry(cfg.size[0], cfg.size[1], cfg.size[2]);
        const boxMat = new THREE.MeshLambertMaterial({ color: cfg.color });
        const boxMesh = new THREE.Mesh(boxGeo, boxMat);
        boxMesh.position.y = cfg.size[1] / 2;
        boxMesh.userData.agentId = cfg.id;
        addBlackEdges(boxMesh, boxGeo);
        bodyGroup.add(boxMesh);
        clickableMeshes.push(boxMesh);

        // Architectural detail on top of each node
        if (cfg.kind === "platform") {
          // Mini stylized business owner figures on platform (homage to Reference Image 1!)
          const figColors = [0xffc900, 0xff90e8, 0x90a8ed, 0x23a094];
          [
            [-0.45, -0.25],
            [0, -0.25],
            [0.45, -0.25],
            [-0.24, 0.24],
            [0.24, 0.24],
          ].forEach(([fx, fz], idx) => {
            const bodyG = new THREE.CylinderGeometry(0.11, 0.13, 0.34, 10);
            const figBody = new THREE.Mesh(
              bodyG,
              new THREE.MeshLambertMaterial({ color: figColors[idx % figColors.length] })
            );
            figBody.position.set(fx, cfg.size[1] + 0.17, fz);
            addBlackEdges(figBody, bodyG);
            bodyGroup.add(figBody);

            const headG = new THREE.SphereGeometry(0.1, 10, 10);
            const figHead = new THREE.Mesh(headG, new THREE.MeshLambertMaterial({ color: 0xffffff }));
            figHead.position.set(fx, cfg.size[1] + 0.42, fz);
            bodyGroup.add(figHead);
          });
        } else if (cfg.kind === "leader") {
          // Leader crown cap + dark visor on Supervisor Rita block
          const capGeo = new THREE.BoxGeometry(1.1, 0.26, 0.9);
          const cap = new THREE.Mesh(capGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));
          cap.position.y = cfg.size[1] + 0.13;
          addBlackEdges(cap, capGeo);
          bodyGroup.add(cap);

          const visorGeo = new THREE.BoxGeometry(1.1, 0.45, 0.08);
          const visor = new THREE.Mesh(visorGeo, matBlack);
          visor.position.set(0, cfg.size[1] * 0.6, cfg.size[2] / 2 + 0.03);
          bodyGroup.add(visor);

          const eyeGeo = new THREE.BoxGeometry(0.12, 0.22, 0.04);
          const eyeL = new THREE.Mesh(eyeGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
          eyeL.position.set(-0.22, cfg.size[1] * 0.6, cfg.size[2] / 2 + 0.06);
          const eyeR = eyeL.clone();
          eyeR.position.x = 0.22;
          bodyGroup.add(eyeL, eyeR);
        } else if (cfg.kind === "critic") {
          // Critic Minimax Shield Beacon on top
          const shieldGeo = new THREE.OctahedronGeometry(0.32, 0);
          const shield = new THREE.Mesh(shieldGeo, new THREE.MeshLambertMaterial({ color: 0xffc900 }));
          shield.position.y = cfg.size[1] + 0.44;
          addBlackEdges(shield, shieldGeo);
          bodyGroup.add(shield);
          group.userData.beacon = shield;
        } else {
          // Clean top status bar tile on specialist blocks
          const barGeo = new THREE.BoxGeometry(cfg.size[0] * 0.64, 0.16, cfg.size[2] * 0.56);
          const bar = new THREE.Mesh(barGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }));
          bar.position.y = cfg.size[1] + 0.08;
          addBlackEdges(bar, barGeo);
          bodyGroup.add(bar);
        }

        group.add(bodyGroup);
        scene.add(group);

        nodeMap[cfg.id] = {
          cfg,
          group,
          bodyGroup,
          boxMat,
          baseY: 0,
          targetLift: 0,
          currentLift: 0,
          anchorOffsetY: cfg.size[1] + (cfg.kind === "critic" ? 0.95 : 0.65),
        };

        // Create crisp interactive HTML label pinned to this 3D block
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "agent-3d-label";
        btn.dataset.agentId = cfg.id;
        btn.innerHTML = `${cfg.labelAr}<small>${cfg.labelEn}</small>`;
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          selectAgent(cfg.id);
        });
        labelsLayer.appendChild(btn);
        labelElements[cfg.id] = btn;
      });

      // Build Crisp 3D Dashed Pipes + Animated Packets
      const pipeObjects = [];
      PIPES.forEach((pipeCfg, idx) => {
        const a = nodeMap[pipeCfg.from].cfg.pos;
        const b = nodeMap[pipeCfg.to].cfg.pos;
        const y = pipeCfg.stage === 5 ? 0.28 : 0.14;

        // Orthogonal L-shaped / curved architectural routing
        const midX = (a[0] + b[0]) / 2;
        const pts = [
          new THREE.Vector3(a[0], y, a[2]),
          new THREE.Vector3(midX, y, a[2]),
          new THREE.Vector3(midX, y, b[2]),
          new THREE.Vector3(b[0], y, b[2]),
        ];
        const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.18);
        const sampled = curve.getPoints(36);
        const lineGeo = new THREE.BufferGeometry().setFromPoints(sampled);
        const lineMat = new THREE.LineDashedMaterial({
          color: 0x000000,
          dashSize: 0.28,
          gapSize: 0.16,
          linewidth: 2,
        });
        const line = new THREE.Line(lineGeo, lineMat);
        line.computeLineDistances();
        scene.add(line);

        // Animated 3D Data Packet Cube with black edges
        const pktGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
        const pktMat = new THREE.MeshLambertMaterial({ color: pipeCfg.color });
        const pktMesh = new THREE.Mesh(pktGeo, pktMat);
        addBlackEdges(pktMesh, pktGeo);
        scene.add(pktMesh);

        pipeObjects.push({
          cfg: pipeCfg,
          curve,
          lineMat,
          pktMesh,
          pktMat,
          progress: (idx * 0.23) % 1,
          speed: 0.28 + (idx % 3) * 0.05,
        });
      });

      // Selection, Live SSE & Step Replay state
      let selectedAgentId = "supervisor";
      let activeStage = 0; // 0 = continuous live flow; 1..5 = step-by-step highlight
      let liveRoles = []; // Real-time active roles driven by SSE stream
      let stepTimer = null;
      let criticAlertMode = false;

      const STAGE_MESSAGES = {
        0: "المرحلة الحالية: تدفق حي مستمر — اضغط على أي وكيل أو شغّل دورة كاملة خطوة بخطوة",
        1: "المرحلة 1/5: صاحب البيزنس يرسل السؤال والملفات ← المشرف القائد (Supervisor Leader) يختار السياسة",
        2: "المرحلة 2/5: تشغيل وكلاء التعديل أولاً (Diagnostic + Data Analyst) لاستخراج الحقائق وحساب هوامش الربح",
        3: "المرحلة 3/5: تفويض متوازي + توازن Nash للـ 4 متابعين (OR Strategist + Stackelberg Pricing + Playbooks)",
        4: "المرحلة 4/5: الناقد (Critic Agent) يراجع الـ [[slot_id]] ويشغّل اختبار أمان LP Minimax ضد الصدمات",
        5: "المرحلة 5/5: اعتماد القرار الموثّق وإرسال الخطة النهائية (0% هلوسة) للمشرف ثم صاحب البيزنس!",
      };

      const STAGE_HIGHLIGHTS = {
        1: ["user", "supervisor"],
        2: ["supervisor", "diagnostic", "data_analyst"],
        3: ["data_analyst", "or_strategist", "competitor_strategist", "research_playbook"],
        4: ["or_strategist", "competitor_strategist", "research_playbook", "critic"],
        5: ["critic", "supervisor", "user"],
      };

      function updateLabelClasses() {
        const hl =
          liveRoles.length > 0
            ? liveRoles
            : activeStage > 0
              ? STAGE_HIGHLIGHTS[activeStage] || []
              : ["supervisor", "competitor_strategist", "critic"];
        Object.keys(labelElements).forEach((id) => {
          const el = labelElements[id];
          el.classList.toggle("is-selected", id === selectedAgentId);
          el.classList.toggle("is-highlighted", hl.includes(id));
        });
      }

      function setLiveAgents(roles, statusMessage) {
        if (stepTimer) {
          clearInterval(stepTimer);
          stepTimer = null;
          activeStage = 0;
        }
        const normalized = (roles || []).filter((r) => Boolean(nodeMap[r]));
        liveRoles = normalized;
        if (traceEl && statusMessage) {
          traceEl.textContent = statusMessage;
        }
        Object.keys(nodeMap).forEach((id) => {
          nodeMap[id].targetLift = normalized.includes(id) ? 0.56 : 0;
        });
        if (normalized.length > 0) {
          selectedAgentId = normalized[normalized.length - 1];
          if (typeof window.onRitaAgentSelected === "function") {
            window.onRitaAgentSelected(selectedAgentId);
          }
        }
        updateLabelClasses();
      }

      function clearLiveAgents(statusMessage) {
        liveRoles = [];
        if (traceEl && statusMessage) {
          traceEl.textContent = statusMessage;
        }
        Object.keys(nodeMap).forEach((id) => {
          nodeMap[id].targetLift = id === selectedAgentId ? 0.42 : 0;
        });
        updateLabelClasses();
      }

      function selectAgent(agentId) {
        if (!nodeMap[agentId]) return;
        selectedAgentId = agentId;
        Object.keys(nodeMap).forEach((id) => {
          nodeMap[id].targetLift = id === agentId ? 0.42 : 0;
        });
        updateLabelClasses();
        if (typeof window.onRitaAgentSelected === "function") {
          window.onRitaAgentSelected(agentId);
        }
      }

      function setScenarioVisuals(opts) {
        criticAlertMode = Boolean(opts && opts.minimaxNegative);
        if (nodeMap.critic) {
          nodeMap.critic.boxMat.color.setHex(criticAlertMode ? 0xffc900 : 0xebe4d5);
        }
        if (opts && opts.focusAgent) {
          selectAgent(opts.focusAgent);
        }
      }

      function runStepCycle() {
        if (stepTimer) clearInterval(stepTimer);
        activeStage = 1;
        updateStageUI();
        stepTimer = setInterval(() => {
          activeStage += 1;
          if (activeStage > 5) {
            clearInterval(stepTimer);
            stepTimer = null;
            activeStage = 0;
          }
          updateStageUI();
        }, 1700);
      }

      function updateStageUI() {
        if (traceEl) {
          traceEl.textContent = STAGE_MESSAGES[activeStage] || STAGE_MESSAGES[0];
        }
        const hl = STAGE_HIGHLIGHTS[activeStage] || [];
        Object.keys(nodeMap).forEach((id) => {
          if (activeStage > 0) {
            nodeMap[id].targetLift = hl.includes(id) ? 0.46 : 0;
          } else {
            nodeMap[id].targetLift = id === selectedAgentId ? 0.42 : 0;
          }
        });
        updateLabelClasses();
      }

      function resetCamera() {
        targetAzimuth = defaultAzimuth;
        targetPolar = defaultPolar;
      }

      // Pointer drag-orbit + raycasting clicks on 3D blocks
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      let dragging = false;
      let moved = false;
      let prevX = 0;
      let prevY = 0;

      renderer.domElement.addEventListener("pointerdown", (e) => {
        dragging = true;
        moved = false;
        prevX = e.clientX;
        prevY = e.clientY;
        renderer.domElement.setPointerCapture(e.pointerId);
      });

      renderer.domElement.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - prevX;
        const dy = e.clientY - prevY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
        prevX = e.clientX;
        prevY = e.clientY;
        targetAzimuth -= dx * 0.0085;
        targetPolar = THREE.MathUtils.clamp(targetPolar - dy * 0.006, 0.45, 1.25);
      });

      renderer.domElement.addEventListener("pointerup", (e) => {
        if (dragging && !moved) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointer, camera);
          const hits = raycaster.intersectObjects(clickableMeshes, false);
          if (hits.length > 0 && hits[0].object.userData.agentId) {
            selectAgent(hits[0].object.userData.agentId);
          }
        }
        dragging = false;
        try {
          renderer.domElement.releasePointerCapture(e.pointerId);
        } catch (_) {}
      });

      // Resize handler
      function onResize() {
        const w = container.clientWidth;
        const h = container.clientHeight;
        if (w <= 0 || h <= 0) return;
        const asp = w / h;
        camera.left = (-frustumSize * asp) / 2;
        camera.right = (frustumSize * asp) / 2;
        camera.top = frustumSize / 2;
        camera.bottom = -frustumSize / 2;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
      window.addEventListener("resize", onResize);

      // Project 3D label positions onto 2D overlay
      const projVec = new THREE.Vector3();
      function updateLabels() {
        const w = container.clientWidth;
        const h = container.clientHeight;
        Object.keys(nodeMap).forEach((id) => {
          const n = nodeMap[id];
          projVec.set(
            n.cfg.pos[0],
            n.anchorOffsetY + n.currentLift,
            n.cfg.pos[2]
          );
          projVec.project(camera);
          const x = (projVec.x * 0.5 + 0.5) * w;
          const y = (-projVec.y * 0.5 + 0.5) * h;
          const el = labelElements[id];
          el.style.left = `${x.toFixed(1)}px`;
          el.style.top = `${y.toFixed(1)}px`;
        });
      }

      // Animation loop
      const clock = new THREE.Clock();
      function animate() {
        requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.05);
        const t = clock.getElapsedTime();

        camAzimuth += (targetAzimuth - camAzimuth) * Math.min(1, dt * 8);
        camPolar += (targetPolar - camPolar) * Math.min(1, dt * 8);
        updateCamera();

        // Smooth node lift + subtle Critic beacon rotation
        Object.keys(nodeMap).forEach((id) => {
          const n = nodeMap[id];
          n.currentLift += (n.targetLift - n.currentLift) * Math.min(1, dt * 8);
          n.bodyGroup.position.y = n.currentLift;
          if (n.group.userData.beacon && !reducedMotion) {
            n.group.userData.beacon.rotation.y = t * (criticAlertMode ? 4.2 : 1.6);
          }
        });

        // Move 3D data packets along pipes
        pipeObjects.forEach((p) => {
          let isPipeActive = activeStage === 0 || p.cfg.stage === activeStage;
          let speedMult = activeStage > 0 ? 1.85 : 1.0;

          if (liveRoles.length > 0) {
            isPipeActive =
              liveRoles.includes(p.cfg.from) || liveRoles.includes(p.cfg.to);
            speedMult = 2.4;
          }

          const highlightColor =
            liveRoles.length > 0 || activeStage > 0 ? 0x2563eb : 0x000000;
          p.lineMat.color.setHex(isPipeActive ? highlightColor : 0xd2cfc7);
          p.pktMesh.visible = isPipeActive;

          if (!reducedMotion && isPipeActive) {
            p.progress = (p.progress + dt * p.speed * speedMult) % 1;
          }
          const pt = p.curve.getPointAt(p.progress);
          p.pktMesh.position.copy(pt);
          p.pktMesh.position.y += 0.14;
          if (!reducedMotion) {
            p.pktMesh.rotation.y = t * 2.5;
          }
        });

        updateLabels();
        renderer.render(scene, camera);
      }

      // Wire public API & initial state
      api.selectAgent = selectAgent;
      api.setScenarioVisuals = setScenarioVisuals;
      api.setLiveAgents = setLiveAgents;
      api.clearLiveAgents = clearLiveAgents;
      api.runStepCycle = runStepCycle;
      api.resetCamera = resetCamera;

      selectAgent("supervisor");
      animate();
    }

    window.addEventListener("DOMContentLoaded", init);
    return api;
  })();
})();
