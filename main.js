// ============================================
// FLIGHT SIMULATOR — main.js
// Aerodynamic physics + Combat system
// ============================================
(function () {
    'use strict';

    // ─── PHYSICS CONSTANTS ───
    const G = 9.81, RHO = 1.225, WING_AREA = 16.2, WING_SPAN = 11;
    const AR = WING_SPAN * WING_SPAN / WING_AREA, MASS = 1200, MAX_THRUST = 18000;
    const CL_ALPHA = 5, CL0 = 0.28, CL_MAX = 1.6, CD0 = 0.027, CD_GEAR = 0.015;
    const OSWALD = 0.8, PITCH_AUTH = 1.2, YAW_AUTH = 0.5, ROLL_AUTH = 1.5, ANG_DAMP = 5.0;
    const GEAR_H = 2, BRAKE_DECEL = 15, ROLL_FRIC = 0.03;

    // ─── COMBAT CONSTANTS ───
    const BOMB_BLAST = 35, MISSILE_SPEED = 150, MISSILE_TURN = 2.5;
    const NUM_TARGETS = 12, DEATH_DELAY = 3;

    // ─── STATE ───
    let throttle = 0, gearDeployed = true, braking = false;
    const vel = new THREE.Vector3(), angVel = { x: 0, y: 0, z: 0 };
    const keys = {};
    let dead = false, deathTimer = 0;
    let currentWeapon = 0;
    const weaponNames = ['BOMBS', 'MISSILES'];
    const ammo = [20, 8];
    const projectiles = [], explosions = [];
    const targets = [];
    let lockedTarget = null, score = 0;

    // ─── RENDERER ───
    const canvas = document.getElementById('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x7ec8e3);
    scene.fog = new THREE.FogExp2(0xc8dff5, 0.00018);

    const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 15000);

    // ─── LIGHTS ───
    scene.add(new THREE.AmbientLight(0x6688cc, 0.4));
    scene.add(new THREE.HemisphereLight(0x87ceeb, 0x3a7d44, 0.5));
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.2);
    sun.position.set(500, 800, 300);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.near = 1; sc.far = 2000;
    sc.left = sc.bottom = -200; sc.right = sc.top = 200;
    scene.add(sun);

    // ─── TERRAIN ───
    function buildTerrain() {
        const geo = new THREE.PlaneGeometry(10000, 10000, 150, 150);
        geo.rotateX(-Math.PI / 2);
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), z = pos.getZ(i);
            if (Math.abs(x) < 40 && z > -600 && z < 600) continue;
            let h = Math.sin(x * 0.005) * Math.cos(z * 0.005) * 30
                + Math.sin(x * 0.01 + 1) * Math.cos(z * 0.008 + 2) * 15
                + Math.sin(x * 0.02 + 3) * Math.sin(z * 0.015 + 1) * 8;
            const d = Math.sqrt(x * x + z * z);
            if (d > 2000) h += Math.pow((d - 2000) / 2000, 1.5) * 200 + Math.sin(x * 0.003) * Math.cos(z * 0.004) * 100;
            const t = THREE.MathUtils.smoothstep(Math.abs(x), 40, 200);
            pos.setY(i, h * t);
        }
        geo.computeVertexNormals();
        const cols = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
            const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i);
            let r, g, b;
            if (Math.abs(x) < 25 && z > -500 && z < 500) { r = 0.25; g = 0.25; b = 0.27; }
            else if (y < 5) { r = 0.2 + Math.random() * 0.04; g = 0.45 + Math.random() * 0.08; b = 0.15; }
            else if (y < 80) { const f = y / 80; r = 0.2 + f * 0.25; g = 0.45 - f * 0.15; b = 0.15 + f * 0.05; }
            else { const f = Math.min((y - 80) / 200, 1); r = 0.4 + f * 0.5; g = 0.35 + f * 0.5; b = 0.3 + f * 0.55; }
            cols[i * 3] = r; cols[i * 3 + 1] = g; cols[i * 3 + 2] = b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
        mesh.receiveShadow = true; scene.add(mesh);

        // runway markings
        const wh = new THREE.MeshBasicMaterial({ color: 0xffffff });
        for (let z = -480; z < 480; z += 30) {
            const d = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 12), wh);
            d.rotation.x = -Math.PI / 2; d.position.set(0, 0.05, z); scene.add(d);
        }
        for (let e = -1; e <= 1; e += 2)
            for (let i = -8; i <= 8; i += 4) {
                const b = new THREE.Mesh(new THREE.PlaneGeometry(2, 20), wh);
                b.rotation.x = -Math.PI / 2; b.position.set(i, 0.05, e * 480); scene.add(b);
            }
        for (let s = -1; s <= 1; s += 2) {
            const l = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 960), wh);
            l.rotation.x = -Math.PI / 2; l.position.set(s * 22, 0.05, 0); scene.add(l);
        }
    }

    // ─── TERRAIN HEIGHT SAMPLING ───
    function getTerrainHeight(x, z) {
        if (Math.abs(x) < 40 && z > -600 && z < 600) return 0;
        let h = Math.sin(x * 0.005) * Math.cos(z * 0.005) * 30
            + Math.sin(x * 0.01 + 1) * Math.cos(z * 0.008 + 2) * 15
            + Math.sin(x * 0.02 + 3) * Math.sin(z * 0.015 + 1) * 8;
        const d = Math.sqrt(x * x + z * z);
        if (d > 2000) h += Math.pow((d - 2000) / 2000, 1.5) * 200 + Math.sin(x * 0.003) * Math.cos(z * 0.004) * 100;
        const t = THREE.MathUtils.smoothstep(Math.abs(x), 40, 200);
        return Math.max(h * t, 0);
    }

    // ─── TREES ───
    function buildTrees() {
        const tg = new THREE.CylinderGeometry(0.3, 0.4, 3, 5);
        const tm = new THREE.MeshLambertMaterial({ color: 0x5c3a1e });
        const lg = new THREE.ConeGeometry(2.5, 6, 5);
        const lm = new THREE.MeshLambertMaterial({ color: 0x2d5a27 });
        for (let i = 0; i < 350; i++) {
            const x = (Math.random() - 0.5) * 4000, z = (Math.random() - 0.5) * 4000;
            if (Math.abs(x) < 60 && Math.abs(z) < 600) continue;
            const g = new THREE.Group();
            const trunk = new THREE.Mesh(tg, tm); trunk.position.y = 1.5; g.add(trunk);
            const leaf = new THREE.Mesh(lg, lm); leaf.position.y = 5.5; g.add(leaf);
            const s = 0.8 + Math.random() * 1.2; g.scale.set(s, s, s);
            g.position.set(x, 0, z); g.castShadow = true; scene.add(g);
        }
    }

    // ─── AIRCRAFT ───
    let aircraft, propeller, gearGroup;
    function buildAircraft() {
        aircraft = new THREE.Group();
        const body = new THREE.MeshPhongMaterial({ color: 0xf0f0f0, shininess: 80 });
        const accent = new THREE.MeshPhongMaterial({ color: 0x1a73e8, shininess: 60 });
        const dark = new THREE.MeshPhongMaterial({ color: 0x333333, shininess: 40 });
        const red = new THREE.MeshPhongMaterial({ color: 0xe63946, shininess: 60 });
        const glass = new THREE.MeshPhongMaterial({ color: 0x88ccff, transparent: true, opacity: 0.4, shininess: 100 });

        const fg = new THREE.CylinderGeometry(0.7, 0.5, 8, 12); fg.rotateX(Math.PI / 2);
        aircraft.add(new THREE.Mesh(fg, body));
        const ng = new THREE.ConeGeometry(0.7, 2, 12); ng.rotateX(-Math.PI / 2);
        const nose = new THREE.Mesh(ng, dark); nose.position.z = -5; aircraft.add(nose);
        const tg2 = new THREE.ConeGeometry(0.5, 2.5, 12); tg2.rotateX(Math.PI / 2);
        const tail = new THREE.Mesh(tg2, body); tail.position.z = 5.25; aircraft.add(tail);
        const cg = new THREE.SphereGeometry(0.65, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const cockpit = new THREE.Mesh(cg, glass); cockpit.position.set(0, 0.5, -1.5); cockpit.scale.set(1, 0.6, 1.5); aircraft.add(cockpit);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(12, 0.12, 1.8), body); wing.position.set(0, -0.1, 0); aircraft.add(wing);
        for (let s = -1; s <= 1; s += 2) {
            const tip = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.12, 1.8), accent);
            tip.position.set(s * 6.4, -0.1, 0); aircraft.add(tip);
            const wl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.6), accent);
            wl.position.set(s * 6.8, 0.4, 0); wl.rotation.z = s * 0.15; aircraft.add(wl);
        }
        // Missile pylons under wings
        const pylonMat = new THREE.MeshPhongMaterial({ color: 0x666666 });
        const missileMat = new THREE.MeshPhongMaterial({ color: 0xdddddd, shininess: 60 });
        const missileRedMat = new THREE.MeshPhongMaterial({ color: 0xdd3333 });
        for (let s = -1; s <= 1; s += 2) {
            // pylon
            const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.4, 0.8), pylonMat);
            pylon.position.set(s * 3.5, -0.5, 0); aircraft.add(pylon);
            // missile body
            const mBody = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2, 8), missileMat);
            mBody.rotation.x = Math.PI / 2; mBody.position.set(s * 3.5, -0.9, 0); aircraft.add(mBody);
            // missile nose cone
            const mNose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 8), missileRedMat);
            mNose.rotation.x = -Math.PI / 2; mNose.position.set(s * 3.5, -0.9, -1.2); aircraft.add(mNose);
            // missile fins
            for (let f = -1; f <= 1; f += 2) {
                const fin = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 0.3), missileRedMat);
                fin.position.set(s * 3.5 + f * 0.15, -0.9, 0.9); aircraft.add(fin);
            }
            // outer pylon + bomb shape
            const pylon2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.5), pylonMat);
            pylon2.position.set(s * 5, -0.4, 0); aircraft.add(pylon2);
            const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), dark);
            bomb.scale.set(1, 1, 1.8); bomb.position.set(s * 5, -0.7, 0); aircraft.add(bomb);
        }
        aircraft.add(new THREE.Mesh(new THREE.BoxGeometry(4, 0.08, 1.2), body)).position.set(0, 0.2, 5.5);
        const vs = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.5, 1.8), body); vs.position.set(0, 1.3, 5); aircraft.add(vs);
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 1.8), red); st.position.set(0, 2.2, 5); aircraft.add(st);
        propeller = new THREE.Group();
        const bld = new THREE.BoxGeometry(0.15, 2.5, 0.3);
        propeller.add(new THREE.Mesh(bld, dark));
        const b2 = new THREE.Mesh(bld, dark); b2.rotation.z = Math.PI / 2; propeller.add(b2);
        const spn = new THREE.ConeGeometry(0.25, 0.6, 8); spn.rotateX(-Math.PI / 2);
        propeller.add(new THREE.Mesh(spn, dark));
        propeller.position.z = -6; aircraft.add(propeller);
        // Landing gear — beefier with rubber tires
        gearGroup = new THREE.Group();
        const strutMat = new THREE.MeshPhongMaterial({ color: 0x555555, shininess: 40 });
        const tireMat = new THREE.MeshPhongMaterial({ color: 0x222222, shininess: 10 });
        const sg = new THREE.CylinderGeometry(0.08, 0.08, 1.8, 8);
        const tireGeo = new THREE.TorusGeometry(0.3, 0.12, 8, 16);
        // nose gear
        const ns = new THREE.Mesh(sg, strutMat); ns.position.set(0, -1.3, -3); gearGroup.add(ns);
        const nt = new THREE.Mesh(tireGeo, tireMat); nt.rotation.y = Math.PI / 2; nt.position.set(0, -2.2, -3); gearGroup.add(nt);
        // main gear
        for (let s = -1; s <= 1; s += 2) {
            const ms = new THREE.Mesh(sg, strutMat); ms.position.set(s * 1.8, -1.3, 0.5); gearGroup.add(ms);
            const mt = new THREE.Mesh(tireGeo, tireMat); mt.rotation.y = Math.PI / 2; mt.position.set(s * 1.8, -2.2, 0.5); gearGroup.add(mt);
            // axle
            const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), strutMat);
            axle.rotation.z = Math.PI / 2; axle.position.set(s * 1.8, -2.2, 0.5); gearGroup.add(axle);
        }
        aircraft.add(gearGroup);
        aircraft.position.set(0, GEAR_H, 400);
        scene.add(aircraft);
    }

    // ─── TARGETS ───
    const targetPositions = [
        [-300, -200], [400, -500], [-500, -800], [600, 300],
        [-200, 800], [800, -300], [-700, 400], [350, 700],
        [-600, -600], [500, 100], [-400, 500], [700, -700]
    ];
    const targetMat = new THREE.MeshPhongMaterial({ color: 0x8b6914, shininess: 30 });
    const targetTopMat = new THREE.MeshPhongMaterial({ color: 0xcc2222, emissive: 0x661111 });

    function buildTargets() {
        // clear old
        targets.forEach(t => { if (t.mesh) scene.remove(t.mesh); });
        targets.length = 0;
        for (let i = 0; i < NUM_TARGETS; i++) {
            const [tx, tz] = targetPositions[i];
            const g = new THREE.Group();
            // base building
            const base = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 8), targetMat);
            base.position.y = 2.5; base.castShadow = true; g.add(base);
            // red top marker
            const top = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 1, 8), targetTopMat);
            top.position.y = 5.5; g.add(top);
            // flag pole
            const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 8, 4),
                new THREE.MeshBasicMaterial({ color: 0xcc2222 }));
            pole.position.y = 9; g.add(pole);
            // flag
            const flag = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.5),
                new THREE.MeshBasicMaterial({ color: 0xff3333, side: THREE.DoubleSide }));
            flag.position.set(1.5, 12, 0); g.add(flag);

            g.position.set(tx, 0, tz);
            scene.add(g);
            targets.push({ mesh: g, pos: new THREE.Vector3(tx, 3, tz), alive: true });
        }
    }

    // ─── INPUT ───
    function setupInput() {
        window.addEventListener('keydown', e => {
            keys[e.key.toLowerCase()] = true;
            if (e.key === 'Shift') keys['shift'] = true;
            if (e.key.toLowerCase() === 'm' && !dead) {
                const th = getTerrainHeight(aircraft.position.x, aircraft.position.z);
                const airborne = aircraft.position.y > th + GEAR_H + 5;
                if (airborne || !gearDeployed) { // can always extend gear, only retract when airborne
                    gearDeployed = !gearDeployed;
                    if (gearGroup) gearGroup.visible = gearDeployed;
                }
            }
            if (e.key.toLowerCase() === 'b' && !dead) {
                braking = !braking;
            }
            if (e.key === '`' && !dead) {
                currentWeapon = (currentWeapon + 1) % weaponNames.length;
            }
            e.preventDefault();
        });
        window.addEventListener('keyup', e => {
            keys[e.key.toLowerCase()] = false;
            if (e.key === 'Shift') keys['shift'] = false;
        });
        window.addEventListener('mousedown', e => {
            if (e.button === 0 && !dead) fireWeapon();
        });
        window.addEventListener('resize', () => {
            camera.aspect = window.innerWidth / window.innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(window.innerWidth, window.innerHeight);
        });
    }

    // ─── WEAPONS ───
    function fireWeapon() {
        if (ammo[currentWeapon] <= 0) return;
        ammo[currentWeapon]--;

        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        const spawnPos = aircraft.position.clone().add(new THREE.Vector3(0, -2, 0).applyQuaternion(aircraft.quaternion));

        if (currentWeapon === 0) {
            // BOMB
            const mesh = new THREE.Mesh(
                new THREE.SphereGeometry(0.5, 8, 6),
                new THREE.MeshPhongMaterial({ color: 0x333333, shininess: 20 })
            );
            mesh.position.copy(spawnPos);
            scene.add(mesh);
            projectiles.push({
                mesh, type: 'bomb',
                vel: vel.clone(),
                life: 15
            });
        } else {
            // MISSILE
            const g = new THREE.Group();
            const mb = new THREE.Mesh(
                new THREE.CylinderGeometry(0.15, 0.15, 2, 6),
                new THREE.MeshPhongMaterial({ color: 0xdddddd })
            );
            mb.rotation.x = Math.PI / 2; g.add(mb);
            // fins
            for (let s = -1; s <= 1; s += 2) {
                const fin = new THREE.Mesh(
                    new THREE.BoxGeometry(0.6, 0.05, 0.4),
                    new THREE.MeshPhongMaterial({ color: 0xee3333 })
                );
                fin.position.set(s * 0.3, 0, 0.8); g.add(fin);
            }
            g.position.copy(spawnPos);
            scene.add(g);
            projectiles.push({
                mesh: g, type: 'missile',
                vel: fwd.clone().multiplyScalar(MISSILE_SPEED),
                target: lockedTarget,
                life: 10
            });
        }
    }

    function updateProjectiles(dt) {
        for (let i = projectiles.length - 1; i >= 0; i--) {
            const p = projectiles[i];
            p.life -= dt;
            if (p.life <= 0) { scene.remove(p.mesh); projectiles.splice(i, 1); continue; }

            if (p.type === 'bomb') {
                p.vel.y -= G * dt; // gravity
                p.mesh.position.add(p.vel.clone().multiplyScalar(dt));
                // ground hit
                if (p.mesh.position.y <= 0) {
                    createExplosion(p.mesh.position.clone(), 1);
                    checkTargetHit(p.mesh.position, BOMB_BLAST);
                    scene.remove(p.mesh); projectiles.splice(i, 1);
                }
            } else if (p.type === 'missile') {
                // guided toward target
                if (p.target && p.target.alive) {
                    const toTarget = p.target.pos.clone().sub(p.mesh.position).normalize();
                    const currentDir = p.vel.clone().normalize();
                    const newDir = currentDir.lerp(toTarget, MISSILE_TURN * dt).normalize();
                    p.vel.copy(newDir.multiplyScalar(MISSILE_SPEED));
                    // look at target
                    p.mesh.lookAt(p.target.pos);
                    // proximity check
                    const dist = p.mesh.position.distanceTo(p.target.pos);
                    if (dist < 12) {
                        createExplosion(p.mesh.position.clone(), 1.5);
                        checkTargetHit(p.mesh.position, 20);
                        scene.remove(p.mesh); projectiles.splice(i, 1); continue;
                    }
                }
                p.mesh.position.add(p.vel.clone().multiplyScalar(dt));
                // ground hit
                if (p.mesh.position.y <= 0) {
                    createExplosion(p.mesh.position.clone(), 1);
                    checkTargetHit(p.mesh.position, 15);
                    scene.remove(p.mesh); projectiles.splice(i, 1);
                }
            }
        }
    }

    function checkTargetHit(pos, radius) {
        for (const t of targets) {
            if (!t.alive) continue;
            if (t.pos.distanceTo(pos) < radius) {
                t.alive = false;
                t.mesh.visible = false;
                createExplosion(t.pos.clone(), 2);
                score++;
            }
        }
    }

    // ─── EXPLOSIONS ───
    function createExplosion(pos, size) {
        const g = new THREE.Group();
        // fireball
        const ball = new THREE.Mesh(
            new THREE.SphereGeometry(1, 12, 8),
            new THREE.MeshBasicMaterial({ color: 0xff8800, transparent: true, opacity: 1 })
        );
        g.add(ball);
        // debris particles
        for (let i = 0; i < 15; i++) {
            const p = new THREE.Mesh(
                new THREE.BoxGeometry(0.5, 0.5, 0.5),
                new THREE.MeshBasicMaterial({ color: i < 5 ? 0xffcc00 : 0xff4400, transparent: true, opacity: 1 })
            );
            p.userData.vel = new THREE.Vector3(
                (Math.random() - 0.5) * 40,
                Math.random() * 30 + 10,
                (Math.random() - 0.5) * 40
            );
            g.add(p);
        }
        g.position.copy(pos);
        g.userData.timer = 0;
        g.userData.maxTime = 1.5;
        g.userData.size = size;
        scene.add(g);
        explosions.push(g);
    }

    function updateExplosions(dt) {
        for (let i = explosions.length - 1; i >= 0; i--) {
            const ex = explosions[i];
            ex.userData.timer += dt;
            const t = ex.userData.timer / ex.userData.maxTime;
            if (t >= 1) { scene.remove(ex); explosions.splice(i, 1); continue; }

            const sz = ex.userData.size;
            // expand fireball
            const ball = ex.children[0];
            const scale = sz * (1 + t * 8);
            ball.scale.setScalar(scale);
            ball.material.opacity = Math.max(1 - t * 1.5, 0);
            ball.material.color.setHex(t < 0.3 ? 0xffffaa : t < 0.6 ? 0xff8800 : 0x662200);

            // debris
            for (let j = 1; j < ex.children.length; j++) {
                const p = ex.children[j];
                if (p.userData.vel) {
                    p.position.add(p.userData.vel.clone().multiplyScalar(dt));
                    p.userData.vel.y -= G * dt * 2;
                    p.material.opacity = Math.max(1 - t * 2, 0);
                    p.scale.setScalar(Math.max(1 - t, 0.1));
                }
            }
        }
    }

    // ─── LOCK-ON ───
    function updateLockOn() {
        lockedTarget = null;
        if (currentWeapon !== 1 || dead) return;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        let bestDist = Infinity;
        for (const t of targets) {
            if (!t.alive) continue;
            const toT = t.pos.clone().sub(aircraft.position);
            const dist = toT.length();
            if (dist > 3000) continue;
            const angle = fwd.angleTo(toT.normalize());
            if (angle < 0.6 && dist < bestDist) { // ~35 degrees cone
                bestDist = dist;
                lockedTarget = t;
            }
        }
    }

    // ─── DEATH / RESTART ───
    const deathOverlay = document.getElementById('death-overlay');
    const deathTimerEl = document.getElementById('death-timer');

    function die() {
        if (dead) return;
        dead = true;
        deathTimer = DEATH_DELAY;
        createExplosion(aircraft.position.clone(), 3);
        aircraft.visible = false;
        deathOverlay.classList.add('active');
    }

    function restart() {
        dead = false;
        deathOverlay.classList.remove('active');
        aircraft.visible = true;
        aircraft.position.set(0, 80, 400);
        aircraft.quaternion.identity();
        vel.set(0, 0, -30); // start with some forward speed in the air
        angVel.x = angVel.y = angVel.z = 0;
        throttle = 0.5;
        gearDeployed = false;
        gearGroup.visible = false;
        braking = false;
        ammo[0] = 20; ammo[1] = 8;
        // clear projectiles
        projectiles.forEach(p => scene.remove(p.mesh));
        projectiles.length = 0;
        // respawn targets
        for (const t of targets) {
            if (!t.alive) { t.alive = true; t.mesh.visible = true; }
        }
        score = 0;
    }

    // ─── PHYSICS ───
    function physics(dt) {
        if (dead) {
            deathTimer -= dt;
            deathTimerEl.textContent = Math.ceil(Math.max(deathTimer, 0));
            if (deathTimer <= 0) restart();
            return;
        }
        dt = Math.min(dt, 0.05);

        if (keys['shift']) throttle = Math.min(throttle + 0.4 * dt, 1);
        if (keys['u']) throttle = Math.max(throttle - 0.4 * dt, 0);

        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(aircraft.quaternion);
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(aircraft.quaternion);

        const spd = vel.length();
        const q = 0.5 * RHO * spd * spd;

        let alpha = 0;
        if (spd > 0.5) {
            const vn = vel.clone().normalize();
            alpha = Math.atan2(-vn.dot(up), vn.dot(fwd));
        }

        let CL = CL0 + CL_ALPHA * alpha;
        const critA = 0.28;
        if (Math.abs(alpha) > critA) CL *= Math.max(1 - (Math.abs(alpha) - critA) / 0.2, 0.15);
        CL = THREE.MathUtils.clamp(CL, -CL_MAX, CL_MAX);

        let liftDir;
        if (spd > 1) {
            liftDir = vel.clone().normalize().cross(right).normalize();
            if (liftDir.dot(up) < 0) liftDir.negate();
        } else { liftDir = new THREE.Vector3(0, 1, 0); }
        const lift = liftDir.multiplyScalar(q * WING_AREA * CL);

        const CDi = (CL * CL) / (Math.PI * AR * OSWALD);
        const CD = CD0 + CDi + (gearDeployed ? CD_GEAR : 0);
        const drag = spd > 0.1 ? vel.clone().normalize().multiplyScalar(-q * WING_AREA * CD) : new THREE.Vector3();

        const thrust = fwd.clone().multiplyScalar(throttle * MAX_THRUST);
        const weight = new THREE.Vector3(0, -MASS * G, 0);

        const F = new THREE.Vector3().add(lift).add(drag).add(thrust).add(weight);

        // GROUND CONTACT — use actual terrain height
        const terrainH = getTerrainHeight(aircraft.position.x, aircraft.position.z);
        const groundLevel = terrainH + GEAR_H + 0.1;
        if (aircraft.position.y <= groundLevel) {
            // Check if landing is survivable: gear down + roughly upright
            const worldUp = new THREE.Vector3(0, 1, 0);
            const uprightness = up.dot(worldUp);
            const isSafeLanding = gearDeployed && uprightness > 0.7;

            if (!isSafeLanding) {
                die();
                return;
            }

            // Safe landing — ground physics
            if (F.y < 0) F.y = 0;
            aircraft.position.y = terrainH + GEAR_H;
            if (vel.y < 0) { vel.y *= -0.2; if (Math.abs(vel.y) < 0.5) vel.y = 0; }
            const gs = new THREE.Vector3(vel.x, 0, vel.z).length();
            if (gs > 0.1) {
                const fd = new THREE.Vector3(vel.x, 0, vel.z).normalize().negate();
                F.add(fd.clone().multiplyScalar(MASS * G * ROLL_FRIC));
                if (braking) F.add(fd.clone().multiplyScalar(MASS * BRAKE_DECEL));
            }
            if (braking && gs < 1.0) { vel.x = 0; vel.z = 0; }
            const cp = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
            const cr = Math.asin(THREE.MathUtils.clamp(right.y, -1, 1));
            angVel.x -= cp * 3 * dt;
            angVel.z += cr * 3 * dt;
        }

        const acc = F.clone().divideScalar(MASS);
        vel.add(acc.multiplyScalar(dt));
        if (vel.length() > 300) vel.normalize().multiplyScalar(300);
        if (aircraft.position.y <= groundLevel && gearDeployed && vel.length() < 0.3 && throttle < 0.01) vel.multiplyScalar(0.9);

        // Sideslip correction — align velocity toward aircraft forward direction
        if (spd > 2) {
            const sideComp = vel.dot(right); // how much velocity is sideways
            vel.add(right.clone().multiplyScalar(-sideComp * 3.0 * dt)); // push velocity forward
        }

        aircraft.position.add(vel.clone().multiplyScalar(dt));
        // Clamp to terrain
        const minY = getTerrainHeight(aircraft.position.x, aircraft.position.z);
        if (aircraft.position.y < minY) aircraft.position.y = minY;

        // angular
        const ce = THREE.MathUtils.clamp(spd / 40, 0.05, 1.0);
        let pi = 0, yi = 0, ri = 0;
        if (keys['s']) pi = 1; if (keys['w']) pi = -1;
        if (keys['a']) yi = 1; if (keys['d']) yi = -1;
        if (keys['q']) ri = 1; if (keys['e']) ri = -1;

        angVel.x += (pi * PITCH_AUTH * ce - angVel.x * ANG_DAMP) * dt;
        angVel.y += (yi * YAW_AUTH * ce - angVel.y * ANG_DAMP) * dt;
        angVel.z += (ri * ROLL_AUTH * ce - angVel.z * ANG_DAMP) * dt;

        // clamp angular velocity to prevent spinning
        const MAX_ANG = 1.2;
        angVel.x = THREE.MathUtils.clamp(angVel.x, -MAX_ANG, MAX_ANG);
        angVel.y = THREE.MathUtils.clamp(angVel.y, -MAX_ANG, MAX_ANG);
        angVel.z = THREE.MathUtils.clamp(angVel.z, -MAX_ANG, MAX_ANG);

        aircraft.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(right, angVel.x * dt));
        aircraft.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(up, angVel.y * dt));
        aircraft.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(fwd, angVel.z * dt));
        aircraft.quaternion.normalize();
    }

    // ─── CAMERA ───
    function updateCamera() {
        const localOffset = new THREE.Vector3(0, 8, 25);
        const worldOffset = localOffset.applyQuaternion(aircraft.quaternion);
        camera.position.copy(aircraft.position).add(worldOffset);
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        camera.lookAt(aircraft.position.clone().add(fwd.multiplyScalar(10)));
    }

    // ─── HUD ───
    const elSpeed = document.getElementById('airspeed');
    const elAlt = document.getElementById('altitude');
    const elVS = document.getElementById('vspeed');
    const elThrottle = document.getElementById('throttle-val');
    const elThrottleFill = document.getElementById('throttle-fill');
    const elHeading = document.getElementById('heading');
    const elGear = document.getElementById('gear-status');
    const elBrake = document.getElementById('brake-status');
    const elStall = document.getElementById('stall-warning');
    const elWeaponName = document.getElementById('weapon-name');
    const elWeaponAmmo = document.getElementById('weapon-ammo');
    const elScore = document.getElementById('score-display');
    const elLock = document.getElementById('lock-indicator');
    const attCanvas = document.getElementById('attitude-canvas');
    const attCtx = attCanvas.getContext('2d');

    function drawAttitude() {
        const w = attCanvas.width, h = attCanvas.height, cx = w / 2, cy = h / 2, r = w / 2 - 4;
        attCtx.clearRect(0, 0, w, h);
        attCtx.save();
        attCtx.beginPath(); attCtx.arc(cx, cy, r, 0, Math.PI * 2); attCtx.clip();
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        const right2 = new THREE.Vector3(1, 0, 0).applyQuaternion(aircraft.quaternion);
        const pitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
        const roll = Math.atan2(right2.y, right2.x);
        attCtx.translate(cx, cy); attCtx.rotate(-roll);
        const pOff = pitch * (r / (Math.PI / 4));
        attCtx.fillStyle = '#2288dd'; attCtx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pOff);
        attCtx.fillStyle = '#885522'; attCtx.fillRect(-r * 2, pOff, r * 4, r * 4);
        attCtx.strokeStyle = '#fff'; attCtx.lineWidth = 2;
        attCtx.beginPath(); attCtx.moveTo(-r * 2, pOff); attCtx.lineTo(r * 2, pOff); attCtx.stroke();
        attCtx.strokeStyle = 'rgba(255,255,255,0.5)'; attCtx.lineWidth = 1;
        for (let d = -20; d <= 20; d += 10) {
            if (d === 0) continue;
            const y = pOff - d * (r / 45);
            attCtx.beginPath(); attCtx.moveTo(-20, y); attCtx.lineTo(20, y); attCtx.stroke();
            attCtx.fillStyle = '#fff'; attCtx.font = '9px JetBrains Mono';
            attCtx.fillText(Math.abs(d) + '', 24, y + 3);
        }
        attCtx.restore();
        attCtx.strokeStyle = '#f77f00'; attCtx.lineWidth = 3;
        attCtx.beginPath(); attCtx.moveTo(cx - 30, cy); attCtx.lineTo(cx - 10, cy); attCtx.stroke();
        attCtx.beginPath(); attCtx.moveTo(cx + 10, cy); attCtx.lineTo(cx + 30, cy); attCtx.stroke();
        attCtx.fillStyle = '#f77f00';
        attCtx.beginPath(); attCtx.arc(cx, cy, 3, 0, Math.PI * 2); attCtx.fill();
    }

    function updateHUD() {
        if (dead) return;
        const kts = vel.length() * 1.94384;
        const altFt = aircraft.position.y * 3.28084;
        const vsFpm = vel.y * 196.85;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(aircraft.quaternion);
        let hdg = Math.atan2(fwd.x, -fwd.z) * 180 / Math.PI;
        if (hdg < 0) hdg += 360;

        elSpeed.textContent = Math.round(kts);
        elAlt.textContent = Math.round(altFt);
        elVS.textContent = (vsFpm >= 0 ? '+' : '') + Math.round(vsFpm);
        elThrottle.textContent = Math.round(throttle * 100);
        elThrottleFill.style.width = (throttle * 100) + '%';
        elHeading.textContent = String(Math.round(hdg)).padStart(3, '0');

        elGear.textContent = gearDeployed ? 'GEAR ▼ DOWN' : 'GEAR ▲ UP';
        elGear.className = 'status-item' + (gearDeployed ? '' : ' active');
        elBrake.textContent = braking ? 'FRED WANG FRED WANGBRK ON' : 'BRK OFF';
        elBrake.className = 'status-item' + (braking ? ' active' : '');

        const spd = vel.length();
        const stalling = spd > 5 && spd < 22 && aircraft.position.y > GEAR_H + 2;
        elStall.style.display = stalling ? 'block' : 'none';
        elStall.className = 'status-item warning';

        // weapons
        elWeaponName.textContent = weaponNames[currentWeapon];
        elWeaponAmmo.textContent = ammo[currentWeapon];
        const aliveTargets = targets.filter(t => t.alive).length;
        elScore.textContent = 'TARGETS: ' + score + ' / ' + NUM_TARGETS;

        // lock indicator
        if (lockedTarget && lockedTarget.alive) {
            const screenPos = lockedTarget.pos.clone().project(camera);
            const sx = (screenPos.x * 0.5 + 0.5) * window.innerWidth;
            const sy = (-screenPos.y * 0.5 + 0.5) * window.innerHeight;
            if (screenPos.z > 0 && screenPos.z < 1) {
                elLock.style.display = 'block';
                elLock.style.left = sx + 'px';
                elLock.style.top = sy + 'px';
            } else {
                elLock.style.display = 'none';
            }
        } else {
            elLock.style.display = 'none';
        }

        drawAttitude();
    }

    // ─── LOOP ───
    let lastTime = 0;
    function loop(t) {
        requestAnimationFrame(loop);
        const dt = lastTime ? (t - lastTime) / 1000 : 0.016;
        lastTime = t;

        physics(dt);
        if (!dead) {
            propeller.rotation.z += throttle * 40 * dt;
            updateLockOn();
        }
        updateProjectiles(dt);
        updateExplosions(dt);
        updateCamera();
        updateHUD();
        renderer.render(scene, camera);
    }

    // ─── INIT ───
    buildTerrain();
    buildTrees();
    buildAircraft();
    buildTargets();
    setupInput();

    // start airborne
    aircraft.position.set(0, 80, 400);
    vel.set(0, 0, -30);
    throttle = 0.5;
    gearDeployed = false;
    gearGroup.visible = false;

    setTimeout(() => {
        document.getElementById('loading').classList.add('hidden');
        requestAnimationFrame(loop);
    }, 2200);
})();
