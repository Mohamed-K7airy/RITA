import { useEffect, useRef } from "react";
import { useThemeStore } from "@/stores/themeStore";

interface Point3D {
  x: number;
  y: number;
  z: number;
}

function createFibonacciSphere(count: number): Point3D[] {
  const pts: Point3D[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const radius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i;
    pts.push({
      x: Math.cos(theta) * radius,
      y,
      z: Math.sin(theta) * radius,
    });
  }
  return pts;
}

export function ParticleSphereCanvas({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const theme = useThemeStore((s) => s.theme);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const points = createFibonacciSphere(420);
    const stars = Array.from({ length: 48 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      r: (i % 3) * 0.45 + 0.6,
    }));

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    let animId = 0;
    let angle = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const dotColor = theme === "dark" ? "79, 139, 255" : "37, 99, 235";
      const starColor = theme === "dark" ? "148, 163, 184" : "71, 85, 105";

      // Ambient outer stars
      for (const s of stars) {
        ctx.fillStyle = `rgba(${starColor}, ${theme === "dark" ? 0.35 : 0.28})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      const cx = w / 2;
      const cy = h / 2;
      const radius = Math.min(w, h) * 0.36;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      for (const p of points) {
        const rx = p.x * cosA - p.z * sinA;
        const rz = p.x * sinA + p.z * cosA;
        const scale = 0.72 + (rz + 1) * 0.28;
        const px = cx + rx * radius;
        const py = cy + p.y * radius;
        const alpha = Math.max(0.08, (rz + 1) * 0.42);
        ctx.fillStyle = `rgba(${dotColor}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(px, py, 1.35 * scale, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!reduceMotion && !document.hidden) {
        angle += 0.0032;
        animId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    const onVisibility = () => {
      if (!document.hidden && !reduceMotion) {
        window.cancelAnimationFrame(animId);
        animId = window.requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.cancelAnimationFrame(animId);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
    />
  );
}
