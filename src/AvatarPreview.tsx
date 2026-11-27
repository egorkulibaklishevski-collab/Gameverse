import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export interface AvatarWearable {
  name: string;
  category: string;
}

export interface AvatarAppearance {
  rigType: "R6" | "R15";
  skinColor: string;
  bodyScale: number;
  motion: "Idle" | "Walk" | "Run" | "Jump" | "Fall" | "Dance";
}

function itemColor(name: string, category: string): THREE.Color {
  const palettes: Record<string, number[]> = {
    Shirts: [0x6254bd, 0x267d6a, 0xb64c5d, 0x365985],
    "T-Shirts": [0xe27b32, 0x267d6a, 0x6254bd, 0xd5ad42],
    "Layered Clothing": [0x554d78, 0x3c6171, 0x804d61],
    Jackets: [0x48536d, 0x496b60, 0x774b4a],
    Hoodies: [0x514b80, 0x426b70, 0x8a5a46],
    Pants: [0x354a68, 0x524a67, 0x554f48],
    Shoes: [0x403b49, 0x68544d, 0x35494e],
  };
  const colors = palettes[category] ?? [0x8272c4, 0x4c9589, 0xbe8060];
  const hash = [...name].reduce((value, char) => (value * 31 + char.charCodeAt(0)) >>> 0, 7);
  return new THREE.Color(colors[hash % colors.length]);
}

function createCharacter(appearance: AvatarAppearance, wearables: AvatarWearable[]): THREE.Group {
  const character = new THREE.Group();
  character.scale.setScalar(appearance.bodyScale);

  const skinMaterial = new THREE.MeshStandardMaterial({ color: appearance.skinColor, roughness: 0.78 });
  const shirtItem = wearables.find((item) => ["Shirts", "T-Shirts", "Layered Clothing", "Jackets", "Hoodies"].includes(item.category));
  const pantsItem = wearables.find((item) => item.category === "Pants");
  const shoesItem = wearables.find((item) => item.category === "Shoes");
  const clothingMaterial = (item: AvatarWearable | undefined, color = 0x6657bf) => new THREE.MeshStandardMaterial({
    color: item ? itemColor(item.name, item.category) : color,
    roughness: 0.86,
  });
  const shirtMaterial = clothingMaterial(shirtItem);
  const pantsMaterial = clothingMaterial(pantsItem, 0x35445f);
  const shoeMaterial = clothingMaterial(shoesItem, 0x302d37);
  const jointMaterial = new THREE.MeshStandardMaterial({ color: appearance.skinColor, roughness: 0.72 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x292a36, roughness: 0.55 });

  const roundedPart = (parent: THREE.Object3D, size: [number, number, number], material: THREE.Material, position: [number, number, number]) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(...size, 3, 0.09), material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const sphere = (parent: THREE.Object3D, radius: number, material: THREE.Material, position: [number, number, number], scale = 1) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 14), material);
    mesh.position.set(...position);
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const torso = new THREE.Group();
  torso.position.y = 1.65;
  character.add(torso);
  roundedPart(torso, [0.96, 1.05, 0.5], shirtMaterial, [0, 0, 0]);

  if (shirtItem?.category === "Jackets" || shirtItem?.category === "Hoodies" || shirtItem?.category === "Layered Clothing") {
    roundedPart(torso, [1.01, 1.08, 0.13], shirtMaterial, [0, 0, 0.27]);
    if (shirtItem.category !== "Hoodies") {
      for (const y of [-0.28, -0.04, 0.2]) sphere(torso, 0.025, trimMaterial, [0, y, 0.345]);
    }
  }

  const head = new THREE.Group();
  head.position.y = 2.48;
  character.add(head);
  roundedPart(head, [0.72, 0.72, 0.68], skinMaterial, [0, 0, 0]);
  const faceItem = wearables.find((item) => item.category === "Faces");
  const eyeMaterial = new THREE.MeshStandardMaterial({
    color: faceItem && /sleep|closed/i.test(faceItem.name) ? 0x513a32 : 0x252731,
    roughness: 0.6,
  });
  sphere(head, 0.055, eyeMaterial, [-0.15, 0.035, 0.345], 0.78);
  sphere(head, 0.055, eyeMaterial, [0.15, 0.035, 0.345], 0.78);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 6, 18, Math.PI), eyeMaterial);
  smile.position.set(0, -0.12, 0.345);
  smile.rotation.z = Math.PI;
  head.add(smile);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.57, 2.02, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(0.57, 2.02, 0);
  character.add(leftArm, rightArm);

  const legGroups: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.25, 1.12, 0);
    character.add(hip);
    legGroups.push(hip);
    const legMaterial = pantsMaterial;
    if (appearance.rigType === "R6") {
      roundedPart(hip, [0.42, 0.98, 0.44], legMaterial, [0, -0.5, 0]);
    } else {
      roundedPart(hip, [0.4, 0.52, 0.42], legMaterial, [0, -0.25, 0]);
      const knee = new THREE.Group();
      knee.position.y = -0.52;
      hip.add(knee);
      roundedPart(knee, [0.38, 0.49, 0.4], legMaterial, [0, -0.24, 0]);
      hip.userData.knee = knee;
    }
    roundedPart(hip, [0.46, 0.23, 0.68], shoeMaterial, [0, -1.02, 0.12]);
  }

  for (const [side, arm] of [[-1, leftArm], [1, rightArm]] as const) {
    const sleeve = shirtItem ? shirtMaterial : skinMaterial;
    if (appearance.rigType === "R6") {
      roundedPart(arm, [0.39, 1.05, 0.43], sleeve, [side * 0.03, -0.5, 0]);
      sphere(arm, 0.14, jointMaterial, [side * 0.03, -1.04, 0]);
    } else {
      roundedPart(arm, [0.37, 0.55, 0.4], sleeve, [side * 0.03, -0.27, 0]);
      const elbow = new THREE.Group();
      elbow.position.y = -0.54;
      arm.add(elbow);
      sphere(elbow, 0.09, jointMaterial, [0, 0, 0]);
      roundedPart(elbow, [0.34, 0.48, 0.37], sleeve, [0, -0.25, 0]);
      sphere(elbow, 0.12, jointMaterial, [0, -0.52, 0]);
      arm.userData.elbow = elbow;
    }
  }

  const hair = wearables.find((item) => item.category === "Hair");
  const hat = wearables.find((item) => item.category === "Hats");
  const headwear = hat ?? hair;
  if (headwear) {
    const material = clothingMaterial(headwear, 0x5e4439);
    if (headwear.category === "Hats") {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 24), material);
      brim.position.y = 0.37;
      head.add(brim);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, 0.28, 20), material);
      crown.position.y = 0.53;
      head.add(crown);
    } else {
      sphere(head, 0.38, material, [0, 0.32, -0.04], 0.82);
      sphere(head, 0.2, material, [-0.28, 0.1, 0.03], 0.84);
      sphere(head, 0.2, material, [0.28, 0.1, 0.03], 0.84);
    }
  }

  const glasses = wearables.find((item) => item.category === "Glasses");
  if (glasses) {
    const frame = clothingMaterial(glasses, 0x20232b);
    for (const x of [-0.14, 0.14]) {
      const lens = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.018, 6, 18), frame);
      lens.position.set(x, 0.03, 0.378);
      head.add(lens);
    }
    roundedPart(head, [0.08, 0.025, 0.025], frame, [0, 0.03, 0.38]);
  }

  const backAccessory = wearables.find((item) => item.category === "Back Accessories");
  if (backAccessory) {
    const pack = new THREE.Group();
    pack.position.set(0, 1.68, -0.34);
    character.add(pack);
    roundedPart(pack, [0.56, 0.65, 0.2], clothingMaterial(backAccessory, 0x486571), [0, 0, 0]);
    roundedPart(pack, [0.35, 0.19, 0.08], trimMaterial, [0, -0.16, 0.12]);
  }

  const shoulderAccessory = wearables.find((item) => item.category === "Shoulder Accessories");
  if (shoulderAccessory) {
    const material = clothingMaterial(shoulderAccessory, 0xa97755);
    sphere(character, 0.22, material, [0.56, 2.03, 0]);
  }

  const neckAccessory = wearables.find((item) => item.category === "Neck Accessories" || item.category === "Accessories");
  if (neckAccessory) {
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.065, 8, 24), clothingMaterial(neckAccessory, 0x8c4d5b));
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 2.18;
    character.add(scarf);
  }

  character.userData.animationParts = { torso, head, leftArm, rightArm, legGroups };
  return character;
}

export function AvatarPreview({
  appearance, wearables,
}: {
  appearance: AvatarAppearance;
  wearables: AvatarWearable[];
}) {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#171922");
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(3.2, 2.7, 6.7);
    camera.lookAt(0, 1.55, 0);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute("aria-label", "3D avatar preview. Drag to rotate and use the wheel to zoom.");
    renderer.domElement.tabIndex = 0;
    mount.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xe5eaff, 0x484255, 2.2));
    const keyLight = new THREE.DirectionalLight(0xffe6c6, 3.2);
    keyLight.position.set(-3, 7, 5);
    keyLight.castShadow = true;
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0x9a8bff, 1.3);
    fillLight.position.set(4, 3, -4);
    scene.add(fillLight);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.5, 48), new THREE.MeshStandardMaterial({ color: 0x292a35, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.08;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(6, 24, 0x555363, 0x353542);
    grid.position.y = -0.06;
    scene.add(grid);

    const character = createCharacter(appearance, wearables);
    scene.add(character);
    let azimuth = Math.atan2(camera.position.x, camera.position.z);
    let distance = camera.position.distanceTo(new THREE.Vector3(0, 1.55, 0));
    let dragging = false;
    let lastX = 0;
    const updateCamera = () => {
      camera.position.set(Math.sin(azimuth) * distance, 1.55 + distance * 0.12, Math.cos(azimuth) * distance);
      camera.lookAt(0, 1.55, 0);
    };
    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      lastX = event.clientX;
      renderer.domElement.setPointerCapture(event.pointerId);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      azimuth -= (event.clientX - lastX) * 0.009;
      lastX = event.clientX;
      updateCamera();
    };
    const onPointerUp = () => { dragging = false; };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      distance = THREE.MathUtils.clamp(distance + event.deltaY * 0.008, 3.5, 10);
      updateCamera();
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    const resize = () => {
      const width = Math.max(1, mount.clientWidth);
      const height = Math.max(1, mount.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);
    const start = performance.now();
    let frame = 0;
    const render = (now: number) => {
      const time = (now - start) / 1000;
      const parts = character.userData.animationParts as {
        torso: THREE.Group;
        head: THREE.Group;
        leftArm: THREE.Group;
        rightArm: THREE.Group;
        legGroups: THREE.Group[];
      };
      const speed = appearance.motion === "Run" ? 11 : 6;
      const swing = appearance.motion === "Run" ? 0.72 : 0.43;
      const step = Math.sin(time * speed);
      parts.torso.position.y = 1.65 + (appearance.motion === "Jump" ? Math.abs(Math.sin(time * 2.8)) * 0.15
        : appearance.motion === "Fall" ? -0.07 : Math.sin(time * 1.7) * 0.018);
      parts.head.rotation.z = appearance.motion === "Dance" ? Math.sin(time * 3.2) * 0.14 : Math.sin(time * 0.65) * 0.025;
      parts.torso.rotation.y = appearance.motion === "Dance" ? Math.sin(time * 3.2) * 0.12 : 0;
      parts.leftArm.rotation.z = appearance.motion === "Walk" || appearance.motion === "Run"
        ? -step * swing : appearance.motion === "Jump" ? -0.52 : appearance.motion === "Fall" ? -0.68
          : appearance.motion === "Dance" ? Math.sin(time * 3.2) * 0.55 : Math.sin(time * 1.7) * 0.025;
      parts.rightArm.rotation.z = appearance.motion === "Walk" || appearance.motion === "Run"
        ? step * swing : appearance.motion === "Jump" ? 0.52 : appearance.motion === "Fall" ? 0.68
          : appearance.motion === "Dance" ? -Math.sin(time * 3.2) * 0.55 : -Math.sin(time * 1.7) * 0.025;
      parts.leftArm.rotation.x = appearance.motion === "Dance" ? Math.sin(time * 1.6) * 0.45 : 0;
      parts.rightArm.rotation.x = appearance.motion === "Dance" ? -Math.sin(time * 1.6) * 0.45 : 0;
      parts.legGroups[0].rotation.x = appearance.motion === "Walk" || appearance.motion === "Run" ? step * swing
        : appearance.motion === "Dance" ? Math.sin(time * 3.2) * 0.22 : 0;
      parts.legGroups[1].rotation.x = appearance.motion === "Walk" || appearance.motion === "Run" ? -step * swing
        : appearance.motion === "Dance" ? -Math.sin(time * 3.2) * 0.22 : 0;
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const material = object.material;
          if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
          else material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [appearance, wearables]);

  return <div className="avatar-3d-preview" ref={mountRef} aria-label="Interactive 3D avatar preview" />;
}
