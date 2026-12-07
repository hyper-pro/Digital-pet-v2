(() => {
  const FRAME_ANIMS = {
    idle: 7,
    walk: 7,
    run: 7,
    sit: 6,
    sleep: 8,
    jump: 5,
    play: 7,
    stretch: 5
  };

  const sprites = {};
  for (const [anim, count] of Object.entries(FRAME_ANIMS)) {
    for (let i = 1; i <= count; i++) {
      for (const suffix of ["", "_L"]) {
        const key = `${anim}_${i}${suffix}`;
        const img = new Image();
        img.src = `frames/${key}.png`;
        sprites[key] = img;
      }
    }
  }

  function getSprite(anim, index, faceRight) {
    const max = FRAME_ANIMS[anim] || 1;
    const idx = Math.max(1, Math.min(max, Math.round(index)));
    const key = `${anim}_${idx}${faceRight ? "" : "_L"}`;
    return sprites[key] || sprites["idle_1"];
  }

  class CatSim {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.interactive = opts.interactive ?? true;
      this.enabled = opts.enabled ?? true;
      this.scale = opts.scale ?? 1.1;
      this.opacity = opts.opacity ?? 1.0;
      this.sleepLock = false;

      this.w = 0;
      this.h = 0;
      this.x = 90;
      this.y = 320;
      this.vx = 0;
      this.vy = 0;
      this.faceRight = true;
      this.wallSide = "none"; // "none" | "left" | "right"

      this.state = "idle";
      this.anim = "idle";
      this.frame = 1;
      this.bobY = 0;
      this.phase = 0;

      this.stateTimer = 0;
      this.stateDuration = 2.2;
      this.animTimer = 0;
      this.blinkTimer = 2.0;
      this.zzzTimer = 0;

      this.targetX = this.x;
      this.targetY = this.y;
      this.zoomiesLeft = 0;
      this.playFrame = 1;
      this.sleepIdx = 0;
      this.sleepCycle = [1, 2, 3, 4, 5, 6, 5, 4, 3, 2];

      this.fx = [];
      this.isDragging = false;
      this.dragMoved = false;
      this.dragOffsetX = 0;
      this.dragOffsetY = 0;

      this.resize();
      this.y = this.floorY();
      this.x = Math.max(20, (this.w - this.spriteW()) * 0.5);

      if (this.interactive) {
        this.bindPointer();
      }
    }

    spriteW() {
      return Math.round(82 * this.scale);
    }

    spriteH() {
      return Math.round(71 * this.scale);
    }

    floorY() {
      return Math.max(40, this.h - this.spriteH() - 18);
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.w = Math.max(100, rect.width || this.canvas.clientWidth || 260);
      this.h = Math.max(100, rect.height || this.canvas.clientHeight || 450);
      this.canvas.width = Math.round(this.w * dpr);
      this.canvas.height = Math.round(this.h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.clamp();
    }

    clamp() {
      const maxX = Math.max(8, this.w - this.spriteW() - 8);
      const minY = 36;
      const maxY = this.floorY();
      if (this.wallSide === "none") {
        this.x = Math.max(8, Math.min(maxX, this.x));
        this.y = Math.max(minY, Math.min(maxY, this.y));
      } else {
        const wallMaxY = Math.max(minY, this.h - this.spriteW() - 20);
        this.y = Math.max(minY, Math.min(wallMaxY, this.y));
      }
    }

    hitTest(px, py) {
      if (!this.enabled) return false;
      const pad = 10;
      if (this.wallSide === "left") {
        return px <= this.spriteH() + pad && py >= this.y - pad && py <= this.y + this.spriteW() + pad;
      }
      if (this.wallSide === "right") {
        return px >= this.w - this.spriteH() - pad && py >= this.y - pad && py <= this.y + this.spriteW() + pad;
      }
      return (
        px >= this.x - pad &&
        px <= this.x + this.spriteW() + pad &&
        py >= this.y - pad &&
        py <= this.y + this.spriteH() + pad
      );
    }

    bindPointer() {
      const getPos = (e) => {
        const rect = this.canvas.getBoundingClientRect();
        return { x: e.clientX - rect.left, y: e.clientY - rect.top };
      };

      this.canvas.addEventListener("pointerdown", (e) => {
        if (!this.enabled) return;
        const p = getPos(e);
        if (!this.hitTest(p.x, p.y)) return;

        this.canvas.setPointerCapture(e.pointerId);
        if (this.wallSide !== "none") {
          this.x = this.wallSide === "left" ? 4 : this.w - this.spriteW() - 4;
          this.wallSide = "none";
        }
        this.isDragging = true;
        this.dragMoved = false;
        this.dragOffsetX = p.x - this.x;
        this.dragOffsetY = p.y - this.y;
        this.state = "drag";
        this.anim = "jump";
        this.frame = 2;
        this.bobY = 0;
      });

      this.canvas.addEventListener("pointermove", (e) => {
        if (!this.isDragging) return;
        const p = getPos(e);
        const nx = p.x - this.dragOffsetX;
        const ny = p.y - this.dragOffsetY;
        if (Math.hypot(nx - this.x, ny - this.y) > 3) {
          this.dragMoved = true;
        }
        if (Math.abs(nx - this.x) > 1.5) {
          this.faceRight = nx > this.x;
        }
        this.x = Math.max(0, Math.min(this.w - this.spriteW(), nx));
        this.y = Math.max(36, Math.min(this.floorY(), ny));
      });

      const endDrag = () => {
        if (!this.isDragging) return;
        this.isDragging = false;
        if (!this.dragMoved) {
          this.pet();
          return;
        }
        const edgeThresh = 18;
        if (this.x <= edgeThresh) {
          this.snapToWall("left");
        } else if (this.x >= this.w - this.spriteW() - edgeThresh) {
          this.snapToWall("right");
        } else {
          this.wallSide = "none";
          if (this.sleepLock) {
            this.state = "sleep";
          } else if (this.y < this.floorY() - 10) {
            this.state = "fall";
            this.vy = 0;
          } else {
            this.enterIdle();
          }
        }
      };

      this.canvas.addEventListener("pointerup", endDrag);
      this.canvas.addEventListener("pointercancel", endDrag);
    }

    snapToWall(side) {
      this.wallSide = side;
      this.clamp();
      if (this.sleepLock) {
        this.state = "sleep";
      } else {
        this.startWallWalk();
      }
    }

    startWallWalk() {
      this.state = "wall_walk";
      const minY = 42;
      const maxY = Math.max(minY, this.h - this.spriteW() - 24);
      let ty = minY + Math.random() * (maxY - minY);
      if (Math.abs(ty - this.y) < 60 && maxY - minY > 80) {
        ty = this.y < (minY + maxY) * 0.5 ? maxY - 12 : minY + 12;
      }
      this.targetY = ty;
    }

    spawnFx(type) {
      let fxX = this.x + this.spriteW() * 0.5;
      let fxY = this.y + 4;
      if (this.wallSide === "left") {
        fxX = this.spriteH() * 0.75;
        fxY = this.y + this.spriteW() * 0.5;
      } else if (this.wallSide === "right") {
        fxX = this.w - this.spriteH() * 0.75;
        fxY = this.y + this.spriteW() * 0.5;
      }
      this.fx.push({
        type,
        x: fxX + (Math.random() - 0.5) * 16,
        y: fxY,
        vx: (Math.random() - 0.5) * 20,
        vy: -36 - Math.random() * 16,
        life: 1.1,
        maxLife: 1.1
      });
    }

    pet() {
      this.spawnFx("heart");
      this.spawnFx("heart");
      if (this.state === "sleep") return;
      if (this.wallSide !== "none") {
        this.state = "wall_idle";
        this.stateTimer = 0;
        this.stateDuration = 1.3;
        this.anim = "sit";
        this.frame = 4;
        return;
      }
      this.state = "pet";
      this.stateTimer = 0;
      this.stateDuration = 1.3;
      this.anim = "sit";
      this.frame = 4;
    }

    play() {
      this.wallSide = "none";
      this.state = "play";
      this.stateTimer = 0;
      this.stateDuration = 4.8;
      this.animTimer = 0;
      this.playFrame = 1;
      this.anim = "play";
      this.frame = 1;
    }

    stretch() {
      this.wallSide = "none";
      this.state = "stretch";
      this.stateTimer = 0;
      this.stateDuration = 3.0;
      this.anim = "stretch";
      this.frame = 2;
    }

    zoomies() {
      this.wallSide = "none";
      this.spawnFx("bang");
      this.state = "zoomies";
      this.zoomiesLeft = 3;
      this.pickTarget(true);
    }

    nap() {
      this.state = "nap_prep";
      this.stateTimer = 0;
      this.stateDuration = 1.2;
      this.anim = "stretch";
      this.frame = 5;
    }

    wake() {
      this.state = "wake";
      this.stateTimer = 0;
      this.stateDuration = 1.0;
      this.anim = "stretch";
      this.frame = 3;
    }

    enterIdle() {
      this.state = this.wallSide !== "none" ? "wall_idle" : "idle";
      this.stateTimer = 0;
      this.stateDuration = 2.0 + Math.random() * 2.5;
      this.blinkTimer = 1.4 + Math.random() * 2.2;
      this.bobY = 0;
      this.anim = "idle";
      this.frame = Math.floor(Math.random() * 4) + 1;
    }

    pickTarget(wide = false) {
      const maxX = Math.max(12, this.w - this.spriteW() - 12);
      const minY = 48;
      const floor = this.floorY();
      let tx = 12 + Math.random() * (maxX - 12);
      if (wide && Math.abs(tx - this.x) < 90) {
        tx = this.x < this.w * 0.5 ? maxX - 10 : 14;
      }
      const ty = Math.random() < 0.38 ? minY + Math.random() * (floor - minY) : floor;
      this.targetX = tx;
      this.targetY = ty;
    }

    pickNext() {
      if (this.sleepLock) {
        this.nap();
        return;
      }
      const r = Math.random();
      if (r < 0.38) {
        this.state = "walk";
        this.pickTarget();
      } else if (r < 0.56) {
        this.play();
      } else if (r < 0.72) {
        this.stretch();
      } else if (r < 0.85) {
        this.zoomies();
      } else if (r < 0.93) {
        this.nap();
      } else {
        this.enterIdle();
      }
    }

    step(dtRaw) {
      const dt = Math.min(0.05, Math.max(0.001, dtRaw));

      for (let i = this.fx.length - 1; i >= 0; i--) {
        const f = this.fx[i];
        f.life -= dt;
        if (f.life <= 0) {
          this.fx.splice(i, 1);
        } else {
          f.x += f.vx * dt;
          f.y += f.vy * dt;
        }
      }

      if (!this.enabled || this.isDragging) return;
      if (this.sleepLock && this.state !== "sleep" && this.state !== "nap_prep") {
        this.nap();
      }

      switch (this.state) {
        case "idle":
          this.stateTimer += dt;
          this.blinkTimer -= dt;
          if (this.blinkTimer <= 0) {
            this.anim = "idle";
            this.frame = this.blinkTimer > -0.1 ? 5 : 6;
            if (this.blinkTimer <= -0.18) {
              this.blinkTimer = 1.8 + Math.random() * 2.5;
              this.frame = Math.floor(Math.random() * 4) + 1;
            }
          }
          if (this.stateTimer >= this.stateDuration) {
            this.pickNext();
          }
          break;

        case "pet":
          this.stateTimer += dt;
          this.anim = "sit";
          this.frame = Math.floor(this.stateTimer * 4) % 2 === 0 ? 4 : 6;
          if (this.stateTimer >= this.stateDuration) {
            this.enterIdle();
          }
          break;

        case "walk": {
          const speed = 58 * this.scale;
          const dx = this.targetX - this.x;
          const dy = this.targetY - this.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= 4) {
            this.x = this.targetX;
            this.y = this.targetY;
            this.enterIdle();
          } else {
            const step = Math.min(dist, speed * dt);
            this.x += (dx / dist) * step;
            this.y += (dy / dist) * step;
            if (Math.abs(dx) > 1) this.faceRight = dx > 0;
            this.phase += step / (30 * this.scale);
            this.anim = "walk";
            this.frame = (Math.floor(this.phase * 4) % 4) + 1;
            const s = Math.sin(this.phase * Math.PI * 2);
            this.bobY = -2 * s * s;
          }
          break;
        }

        case "zoomies": {
          const speed = 175 * this.scale;
          const dx = this.targetX - this.x;
          const dy = this.targetY - this.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= 8) {
            this.x = this.targetX;
            this.y = this.targetY;
            this.zoomiesLeft--;
            if (this.zoomiesLeft > 0) {
              this.pickTarget(true);
            } else {
              this.enterIdle();
            }
          } else {
            const step = Math.min(dist, speed * dt);
            this.x += (dx / dist) * step;
            this.y += (dy / dist) * step;
            if (Math.abs(dx) > 1) this.faceRight = dx > 0;
            this.phase += step / (65 * this.scale);
            this.anim = "run";
            this.frame = (Math.floor(this.phase * 7) % 7) + 1;
            const s = Math.sin(this.phase * Math.PI * 2);
            this.bobY = -3 * s * s;
          }
          break;
        }

        case "fall": {
          const floor = this.floorY();
          this.vy += 1200 * dt;
          this.y = Math.min(floor, this.y + this.vy * dt);
          this.anim = "jump";
          this.frame = 4;
          if (this.y >= floor) {
            this.y = floor;
            this.vy = 0;
            this.enterIdle();
          }
          break;
        }

        case "play":
          this.stateTimer += dt;
          this.animTimer += dt;
          this.anim = "play";
          if (this.animTimer >= 0.22) {
            this.animTimer = 0;
            if (this.playFrame <= 1) this.playFrame = 2;
            else if (this.playFrame >= 7) this.playFrame = 6;
            else this.playFrame += Math.random() < 0.65 ? 1 : -1;
          }
          this.frame = this.playFrame;
          if (this.stateTimer >= this.stateDuration) {
            this.enterIdle();
          }
          break;

        case "stretch":
          this.stateTimer += dt;
          this.anim = "stretch";
          this.frame = this.stateTimer < 0.35 ? 2 : this.stateTimer < 1.2 ? 1 : this.stateTimer < 2.2 ? 4 : 5;
          if (this.stateTimer >= this.stateDuration) {
            this.enterIdle();
          }
          break;

        case "nap_prep":
          this.stateTimer += dt;
          this.anim = "stretch";
          this.frame = this.stateTimer < 0.7 ? 5 : 3;
          if (this.stateTimer >= this.stateDuration) {
            this.state = "sleep";
            this.stateTimer = 0;
            this.stateDuration = 12 + Math.random() * 10;
            this.animTimer = 0;
            this.zzzTimer = 0.4;
          }
          break;

        case "sleep": {
          this.stateTimer += dt;
          this.animTimer += dt;
          this.zzzTimer += dt;
          const fr = this.sleepCycle[this.sleepIdx % this.sleepCycle.length];
          const dwell = fr === 1 || fr === 6 ? 0.9 : 0.5;
          this.anim = "sleep";
          this.frame = fr;
          if (this.animTimer >= dwell) {
            this.animTimer = 0;
            this.sleepIdx++;
          }
          if (this.zzzTimer >= 1.8) {
            this.zzzTimer = 0;
            this.spawnFx("zzz");
          }
          if (!this.sleepLock && this.stateTimer >= this.stateDuration) {
            this.wake();
          }
          break;
        }

        case "wake":
          this.stateTimer += dt;
          this.anim = "stretch";
          this.frame = this.stateTimer < 0.4 ? 3 : this.stateTimer < 0.75 ? 2 : 1;
          if (this.stateTimer >= this.stateDuration) {
            this.enterIdle();
          }
          break;

        case "wall_walk": {
          const speed = 52 * this.scale;
          const dy = this.targetY - this.y;
          const dist = Math.abs(dy);
          if (dist <= 4) {
            this.y = this.targetY;
            this.enterIdle();
          } else {
            const step = Math.min(dist, speed * dt);
            const dir = dy > 0 ? 1 : -1;
            this.y += dir * step;
            this.faceRight = this.wallSide === "left" ? dir > 0 : dir < 0;
            this.phase += step / (30 * this.scale);
            this.anim = "walk";
            this.frame = (Math.floor(this.phase * 4) % 4) + 1;
            const s = Math.sin(this.phase * Math.PI * 2);
            this.bobY = -2 * s * s;
          }
          break;
        }

        case "wall_idle":
          this.stateTimer += dt;
          this.blinkTimer -= dt;
          if (this.blinkTimer <= 0) {
            this.anim = "idle";
            this.frame = 5;
            if (this.blinkTimer <= -0.15) {
              this.blinkTimer = 1.6 + Math.random() * 2.2;
              this.frame = Math.floor(Math.random() * 4) + 1;
            }
          }
          if (this.stateTimer >= this.stateDuration) {
            this.startWallWalk();
          }
          break;
      }

      this.clamp();
    }

    draw() {
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.w, this.h);
      if (!this.enabled) return;

      const img = getSprite(this.anim, this.frame, this.faceRight);
      if (img && img.complete && img.naturalWidth > 0) {
        const sw = this.spriteW();
        const sh = this.spriteH();

        ctx.save();
        ctx.globalAlpha = this.opacity;
        ctx.imageSmoothingEnabled = false;

        if (this.wallSide === "left") {
          ctx.translate(sh, this.y);
          ctx.rotate(Math.PI / 2);
          ctx.drawImage(img, 0, this.bobY, sw, sh);
        } else if (this.wallSide === "right") {
          ctx.translate(this.w - sh, this.y + sw);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(img, 0, this.bobY, sw, sh);
        } else {
          ctx.drawImage(img, this.x, this.y + this.bobY, sw, sh);
        }
        ctx.restore();
      }

      for (const f of this.fx) {
        const alpha = Math.max(0, Math.min(1, f.life / f.maxLife)) * this.opacity;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = "center";
        ctx.font = "bold 16px 'Plus Jakarta Sans', sans-serif";
        if (f.type === "heart") {
          ctx.fillStyle = "#ff5c8a";
          ctx.fillText("♥", f.x, f.y);
        } else if (f.type === "zzz") {
          ctx.fillStyle = "#8aa2ff";
          ctx.fillText("z", f.x, f.y);
        } else if (f.type === "bang") {
          ctx.fillStyle = "#ffc43d";
          ctx.fillText("!", f.x, f.y);
        }
        ctx.restore();
      }
    }
  }

  // Initialize Phone Simulator Cat
  const phoneCanvas = document.getElementById("phoneCatCanvas");
  const phoneCat = new CatSim(phoneCanvas, { interactive: true, enabled: true, scale: 1.1 });

  // Controls
  const simPowerBtn = document.getElementById("simPowerBtn");
  const simStatusBadge = document.getElementById("simStatusBadge");
  const simScaleSlider = document.getElementById("simScaleSlider");
  const simScaleVal = document.getElementById("simScaleVal");
  const simOpacitySlider = document.getElementById("simOpacitySlider");
  const simOpacityVal = document.getElementById("simOpacityVal");
  const simUntouchable = document.getElementById("simUntouchable");
  const simSleep = document.getElementById("simSleep");
  const bgTestBtn = document.getElementById("bgTestBtn");
  const bgTapCount = document.getElementById("bgTapCount");

  let taps = 0;
  bgTestBtn.addEventListener("click", () => {
    taps++;
    bgTapCount.textContent = String(taps);
  });

  function updateStatusBadge() {
    if (!phoneCat.enabled) {
      simStatusBadge.textContent = "Off";
    } else if (phoneCat.sleepLock) {
      simStatusBadge.textContent = "Sleeping";
    } else if (simUntouchable.checked) {
      simStatusBadge.textContent = "Untouchable";
    } else if (phoneCat.wallSide !== "none") {
      simStatusBadge.textContent = "Edge Walk";
    } else {
      simStatusBadge.textContent = "Active";
    }
  }

  simPowerBtn.addEventListener("click", () => {
    phoneCat.enabled = !phoneCat.enabled;
    simPowerBtn.classList.toggle("active", phoneCat.enabled);
    simPowerBtn.textContent = phoneCat.enabled ? "Cat ON" : "Cat OFF";
    updateStatusBadge();
  });

  simScaleSlider.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value);
    phoneCat.scale = val;
    simScaleVal.textContent = `${val.toFixed(1)}x`;
    phoneCat.clamp();
  });

  simOpacitySlider.addEventListener("input", (e) => {
    const val = parseFloat(e.target.value);
    phoneCat.opacity = val;
    simOpacityVal.textContent = `${Math.round(val * 100)}%`;
  });

  simUntouchable.addEventListener("change", (e) => {
    phoneCanvas.classList.toggle("untouchable", e.target.checked);
    updateStatusBadge();
  });

  simSleep.addEventListener("change", (e) => {
    phoneCat.sleepLock = e.target.checked;
    if (e.target.checked) phoneCat.nap();
    else phoneCat.wake();
    updateStatusBadge();
  });

  document.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!phoneCat.enabled) {
        phoneCat.enabled = true;
        simPowerBtn.classList.add("active");
        simPowerBtn.textContent = "Cat ON";
      }
      const action = btn.dataset.action;
      if (action !== "nap" && phoneCat.sleepLock) {
        phoneCat.sleepLock = false;
        simSleep.checked = false;
      }
      switch (action) {
        case "pet":
          phoneCat.pet();
          break;
        case "play":
          phoneCat.play();
          break;
        case "zoomies":
          phoneCat.zoomies();
          break;
        case "stretch":
          phoneCat.stretch();
          break;
        case "nap":
          phoneCat.sleepLock = true;
          simSleep.checked = true;
          phoneCat.nap();
          break;
        case "edge":
          phoneCat.snapToWall(Math.random() < 0.5 ? "left" : "right");
          break;
      }
      updateStatusBadge();
    });
  });

  // Optional Page-Roaming Cat
  const pageCanvas = document.getElementById("pageCatCanvas");
  const roamPageBtn = document.getElementById("roamPageBtn");
  let pageCat = null;

  roamPageBtn.addEventListener("click", () => {
    const active = pageCanvas.hidden;
    pageCanvas.hidden = !active;
    roamPageBtn.classList.toggle("active", active);
    if (active) {
      if (!pageCat) {
        pageCat = new CatSim(pageCanvas, { interactive: false, enabled: true, scale: 1.0 });
      }
      pageCat.resize();
      pageCat.enabled = true;
    } else if (pageCat) {
      pageCat.enabled = false;
    }
  });

  window.addEventListener("resize", () => {
    phoneCat.resize();
    if (pageCat && !pageCanvas.hidden) {
      pageCat.resize();
    }
  });

  let last = performance.now();
  function loop(now) {
    const dt = (now - last) / 1000;
    last = now;
    phoneCat.step(dt);
    phoneCat.draw();
    if (pageCat && !pageCanvas.hidden) {
      pageCat.step(dt);
      pageCat.draw();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
