/* ============================================================================
   DataFlow Studio — Interactive Live Canvas Data-Stream Constellation
   Renders softly drifting data nodes, connecting pipeline edges, and gentle
   cursor interaction behind the frosted-glass UI. Zero dependencies, 60fps
   requestAnimationFrame, adapts to Obsidian/Horizon/Light themes, pauses on
   hidden tabs, and respects prefers-reduced-motion.
   ============================================================================ */

(function () {
  "use strict";

  const PALETTES = {
    obsidian: {
      node: "rgba(34, 211, 238, 0.55)",
      nodeAlt: "rgba(99, 102, 241, 0.52)",
      line: [56, 189, 248],
      pulse: "rgba(16, 185, 129, 0.85)",
      maxLineAlpha: 0.16,
    },
    horizon: {
      node: "rgba(192, 132, 252, 0.58)",
      nodeAlt: "rgba(45, 212, 191, 0.52)",
      line: [192, 132, 252],
      pulse: "rgba(45, 212, 191, 0.85)",
      maxLineAlpha: 0.18,
    },
    light: {
      node: "rgba(79, 70, 229, 0.34)",
      nodeAlt: "rgba(8, 145, 178, 0.3)",
      line: [79, 70, 229],
      pulse: "rgba(14, 165, 233, 0.55)",
      maxLineAlpha: 0.11,
    },
  };

  function getPalette() {
    const theme = document.body.getAttribute("data-theme") || "obsidian";
    return PALETTES[theme] || PALETTES.obsidian;
  }

  function startCanvas() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const stage = document.querySelector(".bg-stage");
    if (!stage) return;

    const canvas = document.createElement("canvas");
    canvas.className = "bg-canvas";
    canvas.setAttribute("aria-hidden", "true");
    stage.prepend(canvas);

    const ctx = canvas.getContext("2d");
    let width = 0;
    let height = 0;
    let nodes = [];
    let packets = [];
    let rafId = null;
    const pointer = { x: -9999, y: -9999 };

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.max(24, Math.min(54, Math.floor((width * height) / 29000)));
      nodes = Array.from({ length: count }, (_, i) => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.38,
        vy: (Math.random() - 0.5) * 0.38,
        r: 1.6 + Math.random() * 1.9,
        alt: i % 2 === 0,
      }));
      packets = [];
    }

    function spawnPacket(a, b) {
      if (packets.length > 10) return;
      packets.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, t: 0, speed: 0.012 + Math.random() * 0.012 });
    }

    function tick() {
      ctx.clearRect(0, 0, width, height);
      const pal = getPalette();
      const linkDist = 148;

      // Update nodes
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;

        // Soft wrap/bounce at edges
        if (n.x < 0 || n.x > width) n.vx *= -1;
        if (n.y < 0 || n.y > height) n.vy *= -1;

        // Subtle pointer repulsion/orbit feel
        const dx = pointer.x - n.x;
        const dy = pointer.y - n.y;
        const d = Math.hypot(dx, dy);
        if (d > 10 && d < 165) {
          n.x -= (dx / d) * 0.25;
          n.y -= (dy / d) * 0.25;
        }
      }

      // Draw connecting pipeline lines
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < linkDist) {
            const alpha = (1 - dist / linkDist) * pal.maxLineAlpha;
            ctx.strokeStyle = `rgba(${pal.line[0]}, ${pal.line[1]}, ${pal.line[2]}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();

            // Occasionally send a glowing data packet pulse along an edge
            if (Math.random() < 0.00055) spawnPacket(a, b);
          }
        }
      }

      // Draw flowing data packets
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.t += p.speed;
        if (p.t >= 1) {
          packets.splice(i, 1);
          continue;
        }
        const x = p.ax + (p.bx - p.ax) * p.t;
        const y = p.ay + (p.by - p.ay) * p.t;
        ctx.fillStyle = pal.pulse;
        ctx.beginPath();
        ctx.arc(x, y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw nodes
      for (const n of nodes) {
        ctx.fillStyle = n.alt ? pal.nodeAlt : pal.node;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
      }

      rafId = requestAnimationFrame(tick);
    }

    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    }, { passive: true });
    window.addEventListener("mouseleave", () => {
      pointer.x = -9999;
      pointer.y = -9999;
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      } else if (!document.hidden && !rafId) {
        tick();
      }
    });

    resize();
    tick();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startCanvas);
  } else {
    startCanvas();
  }
})();
