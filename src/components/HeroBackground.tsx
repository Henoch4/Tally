import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

/* Subtle animated gradient mesh behind the landing hero.
 * Disables on mobile / reduced motion so it never steals
 * attention from the CTAs or drains battery. */
export default function HeroBackground() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !supported) return;

    // Kill-switch: reduced motion or small viewport -> no WebGL
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      window.innerWidth < 768
    ) {
      setSupported(false);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      75,
      container.clientWidth / container.clientHeight,
      0.1,
      1000
    );
    camera.position.z = 5;

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    // Gradient mesh: three planes with different colors, slowly drifting
    const geometry = new THREE.PlaneGeometry(10, 10, 32, 32);

    const materials = [
      new THREE.MeshBasicMaterial({
        color: 0x060510,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshBasicMaterial({
        color: 0x516af6,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshBasicMaterial({
        color: 0x221d4b,
        transparent: true,
        opacity: 0.04,
        side: THREE.DoubleSide,
      }),
    ];

    const meshes = materials.map((mat) => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.z = Math.random() * 2 - 1;
      scene.add(mesh);
      return mesh;
    });

    let frame: number;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const time = Date.now() * 0.001;
      meshes.forEach((mesh, i) => {
        mesh.rotation.x = time * 0.15 + i * 0.5;
        mesh.rotation.y = time * 0.1 + i * 0.3;
        mesh.material.opacity = 0.04 + Math.sin(time + i) * 0.02;
      });
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      meshes.forEach((m) => {
        m.geometry.dispose();
        m.material.dispose();
      });
      renderer.dispose();
      container.innerHTML = "";
    };
  }, [supported]);

  if (!supported) return null;

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 z-0 overflow-hidden"
      style={{ background: "#060510" }}
    />
  );
}
